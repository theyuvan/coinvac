//! Failsafe: guards on SPL token accounts that registered relays can trigger,
//! but that can only ever move funds to the owner's own safe wallet.
//!
//! Funds never leave the user's wallet until a rescue. The guard PDA is the SPL
//! delegate of the protected token account, so the only transfer the program can
//! sign is the one in `rescue`, and `rescue` only pays a token account owned by
//! `guard.safe_wallet`.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::{
    ed25519_program, program_option::COption, sysvar::instructions as ix_sysvar,
};
use anchor_spl::token::{self, Approve, Mint, Revoke, Token, TokenAccount, TransferChecked};

declare_id!("4k7JLo3yCZmDFTFZu4pcW7XNZipMeYbCmo1vUQQ36g8Q");

pub const CONFIG_SEED: &[u8] = b"config";
pub const RELAY_SEED: &[u8] = b"relay";
pub const GUARD_SEED: &[u8] = b"guard";

/// Domain tag of the message a phone key signs to cancel a guard.
/// Message = CANCEL_TAG (8) || guard pubkey (32) || guard.nonce LE (8) = 48 bytes.
pub const CANCEL_TAG: &[u8; 8] = b"FSCANCEL";
pub const CANCEL_MSG_LEN: usize = 48;

pub const MAX_SMS_NUMBER: usize = 20;

#[program]
pub mod failsafe {
    use super::*;

    /// One-time setup of the relay registry.
    pub fn initialize(ctx: Context<Initialize>, open_registry: bool) -> Result<()> {
        let cfg = &mut ctx.accounts.config;
        cfg.admin = ctx.accounts.admin.key();
        cfg.open_registry = open_registry;
        cfg.relay_count = 0;
        cfg.guard_count = 0;
        cfg.bump = ctx.bumps.config;
        Ok(())
    }

    /// A relay key joins the registry. `sms_number` is the public number users text
    /// (opt-in; empty for internet-only relays). With a closed registry the admin co-signs.
    pub fn register_relay(ctx: Context<RegisterRelay>, sms_number: String) -> Result<()> {
        require!(sms_number.len() <= MAX_SMS_NUMBER, FailsafeError::SmsNumberTooLong);
        let cfg = &mut ctx.accounts.config;
        if !cfg.open_registry {
            let admin = ctx.accounts.admin.as_ref().ok_or(FailsafeError::RegistryClosed)?;
            require_keys_eq!(admin.key(), cfg.admin, FailsafeError::RegistryClosed);
        }
        let relay = &mut ctx.accounts.relay;
        relay.authority = ctx.accounts.authority.key();
        relay.sms_number = sms_number;
        relay.registered_at = Clock::get()?.unix_timestamp;
        relay.rescue_count = 0;
        relay.cancel_count = 0;
        relay.bump = ctx.bumps.relay;
        cfg.relay_count = cfg.relay_count.saturating_add(1);
        emit!(RelayRegistered { relay: relay.key(), authority: relay.authority });
        Ok(())
    }

    /// Changes the SMS number a relay publishes. Only the relay's own key can sign.
    /// An empty number means the relay takes commands over the internet only.
    pub fn update_relay(ctx: Context<UpdateRelay>, sms_number: String) -> Result<()> {
        require!(sms_number.len() <= MAX_SMS_NUMBER, FailsafeError::SmsNumberTooLong);
        let relay = &mut ctx.accounts.relay;
        relay.sms_number = sms_number;
        emit!(RelayUpdated { relay: relay.key(), authority: relay.authority });
        Ok(())
    }

    /// Records a guard and, in the same instruction, approves the guard PDA as the
    /// SPL delegate of the protected token account for `amount`.
    pub fn create_guard(ctx: Context<CreateGuard>, args: CreateGuardArgs) -> Result<()> {
        require!(args.amount > 0, FailsafeError::ZeroAmount);
        require!(args.trigger_kind <= TriggerKind::MAX, FailsafeError::BadTrigger);
        require!(args.threshold_bps > 0 && args.threshold_bps <= 10_000, FailsafeError::BadTrigger);
        require!(args.window_secs > 0, FailsafeError::BadTrigger);
        require!(args.amount <= ctx.accounts.token_account.amount, FailsafeError::AmountExceedsBalance);
        require_keys_neq!(
            args.safe_wallet,
            ctx.accounts.owner.key(),
            FailsafeError::SafeWalletIsOwner
        );

        token::approve(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Approve {
                    to: ctx.accounts.token_account.to_account_info(),
                    delegate: ctx.accounts.guard.to_account_info(),
                    authority: ctx.accounts.owner.to_account_info(),
                },
            ),
            args.amount,
        )?;

        let clock = Clock::get()?;
        let guard = &mut ctx.accounts.guard;
        guard.owner = ctx.accounts.owner.key();
        guard.token_account = ctx.accounts.token_account.key();
        guard.mint = ctx.accounts.mint.key();
        guard.safe_wallet = args.safe_wallet;
        guard.phone_key = args.phone_key;
        guard.watch_mint = args.watch_mint;
        guard.trigger_kind = args.trigger_kind;
        guard.threshold_bps = args.threshold_bps;
        guard.window_secs = args.window_secs;
        guard.amount = args.amount;
        guard.status = GuardStatus::Active as u8;
        // Fresh per guard, so a cancel signed for an old guard at this address cannot replay.
        guard.nonce = clock.slot;
        guard.created_at = clock.unix_timestamp;
        guard.closed_by = Pubkey::default();
        guard.reason_code = 0;
        guard.bump = ctx.bumps.guard;

        let cfg = &mut ctx.accounts.config;
        cfg.guard_count = cfg.guard_count.saturating_add(1);

        emit!(GuardCreated {
            guard: guard.key(),
            owner: guard.owner,
            watch_mint: guard.watch_mint,
            trigger_kind: guard.trigger_kind,
            threshold_bps: guard.threshold_bps,
        });
        Ok(())
    }

    /// Any registered relay moves the delegated funds to the guard's safe wallet.
    /// There is no other destination: the account constraints pin it.
    pub fn rescue(ctx: Context<Rescue>, reason_code: u8) -> Result<()> {
        let guard = &ctx.accounts.guard;
        require!(guard.status == GuardStatus::Active as u8, FailsafeError::GuardNotActive);

        let src = &ctx.accounts.token_account;
        require!(src.delegate == COption::Some(guard.key()), FailsafeError::DelegateRevoked);
        let amount = src.delegated_amount.min(src.amount).min(guard.amount);
        require!(amount > 0, FailsafeError::NothingToRescue);

        let token_account_key = guard.token_account;
        let seeds: &[&[u8]] = &[GUARD_SEED, token_account_key.as_ref(), &[guard.bump]];
        token::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                TransferChecked {
                    from: ctx.accounts.token_account.to_account_info(),
                    mint: ctx.accounts.mint.to_account_info(),
                    to: ctx.accounts.safe_token_account.to_account_info(),
                    authority: ctx.accounts.guard.to_account_info(),
                },
                &[seeds],
            ),
            amount,
            ctx.accounts.mint.decimals,
        )?;

        let guard = &mut ctx.accounts.guard;
        guard.status = GuardStatus::Rescued as u8;
        guard.closed_by = ctx.accounts.relay_authority.key();
        guard.reason_code = reason_code;
        let relay = &mut ctx.accounts.relay;
        relay.rescue_count = relay.rescue_count.saturating_add(1);

        emit!(GuardRescued {
            guard: guard.key(),
            relay: relay.authority,
            amount,
            destination: ctx.accounts.safe_token_account.key(),
            reason_code,
        });
        Ok(())
    }

    /// Owner kills the guard with their wallet (online path).
    pub fn cancel_guard(ctx: Context<CancelGuard>) -> Result<()> {
        let guard = &mut ctx.accounts.guard;
        require!(guard.status == GuardStatus::Active as u8, FailsafeError::GuardNotActive);
        guard.status = GuardStatus::Cancelled as u8;
        guard.closed_by = ctx.accounts.owner.key();
        emit!(GuardCancelled { guard: guard.key(), by_phone: false });
        Ok(())
    }

    /// Anyone (usually a relay that received the SMS) submits a cancel signed by the
    /// guard's phone key. The preceding instruction must be an Ed25519 program
    /// instruction verifying that signature over the 48-byte cancel message.
    pub fn cancel_guard_by_phone(ctx: Context<CancelGuardByPhone>) -> Result<()> {
        let guard = &ctx.accounts.guard;
        require!(guard.status == GuardStatus::Active as u8, FailsafeError::GuardNotActive);

        let mut expected = [0u8; CANCEL_MSG_LEN];
        expected[..8].copy_from_slice(CANCEL_TAG);
        expected[8..40].copy_from_slice(guard.key().as_ref());
        expected[40..48].copy_from_slice(&guard.nonce.to_le_bytes());

        verify_ed25519_ix(
            &ctx.accounts.instructions.to_account_info(),
            &guard.phone_key,
            &expected,
        )?;

        let guard = &mut ctx.accounts.guard;
        guard.status = GuardStatus::Cancelled as u8;
        guard.closed_by = guard.phone_key;
        if let Some(relay) = ctx.accounts.relay.as_mut() {
            relay.cancel_count = relay.cancel_count.saturating_add(1);
        }
        emit!(GuardCancelled { guard: guard.key(), by_phone: true });
        Ok(())
    }

    /// Owner revokes the delegate and closes the guard (any status), reclaiming rent.
    pub fn close_guard(ctx: Context<CloseGuard>) -> Result<()> {
        let ta = &ctx.accounts.token_account;
        if ta.delegate == COption::Some(ctx.accounts.guard.key()) {
            token::revoke(CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Revoke {
                    source: ctx.accounts.token_account.to_account_info(),
                    authority: ctx.accounts.owner.to_account_info(),
                },
            ))?;
        }
        emit!(GuardClosed { guard: ctx.accounts.guard.key() });
        Ok(())
    }
}

/// Checks that the instruction right before this one is an Ed25519 program
/// instruction with exactly one signature, by `pubkey`, over `msg`, with all
/// offsets pointing inside that same instruction.
fn verify_ed25519_ix(ix_sysvar_account: &AccountInfo, pubkey: &Pubkey, msg: &[u8]) -> Result<()> {
    let current = ix_sysvar::load_current_index_checked(ix_sysvar_account)?;
    require!(current > 0, FailsafeError::MissingEd25519Ix);
    let ix = ix_sysvar::load_instruction_at_checked((current - 1) as usize, ix_sysvar_account)?;
    require_keys_eq!(ix.program_id, ed25519_program::ID, FailsafeError::MissingEd25519Ix);
    require!(ix.accounts.is_empty(), FailsafeError::BadEd25519Ix);

    let d = &ix.data;
    // Header: num_signatures (1) + padding (1) + one 14-byte offsets struct.
    require!(d.len() >= 16 && d[0] == 1, FailsafeError::BadEd25519Ix);
    let rd = |o: usize| u16::from_le_bytes([d[o], d[o + 1]]);
    let sig_off = rd(2) as usize;
    let sig_ix = rd(4);
    let pk_off = rd(6) as usize;
    let pk_ix = rd(8);
    let msg_off = rd(10) as usize;
    let msg_len = rd(12) as usize;
    let msg_ix = rd(14);

    // u16::MAX means "this instruction"; anything else could point at attacker data.
    require!(
        sig_ix == u16::MAX && pk_ix == u16::MAX && msg_ix == u16::MAX,
        FailsafeError::BadEd25519Ix
    );
    require!(sig_off + 64 <= d.len(), FailsafeError::BadEd25519Ix);
    require!(pk_off + 32 <= d.len(), FailsafeError::BadEd25519Ix);
    require!(msg_off + msg_len <= d.len(), FailsafeError::BadEd25519Ix);
    require!(&d[pk_off..pk_off + 32] == pubkey.as_ref(), FailsafeError::WrongPhoneKey);
    require!(&d[msg_off..msg_off + msg_len] == msg, FailsafeError::WrongCancelMessage);
    Ok(())
}

// ---------------------------------------------------------------- accounts

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,
    #[account(mut)]
    pub admin: Signer<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct RegisterRelay<'info> {
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(
        init,
        payer = authority,
        space = 8 + Relay::INIT_SPACE,
        seeds = [RELAY_SEED, authority.key().as_ref()],
        bump
    )]
    pub relay: Account<'info, Relay>,
    #[account(mut)]
    pub authority: Signer<'info>,
    pub admin: Option<Signer<'info>>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct UpdateRelay<'info> {
    #[account(
        mut,
        seeds = [RELAY_SEED, authority.key().as_ref()],
        bump = relay.bump,
        has_one = authority @ FailsafeError::NotARelay,
    )]
    pub relay: Account<'info, Relay>,
    pub authority: Signer<'info>,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone)]
pub struct CreateGuardArgs {
    pub safe_wallet: Pubkey,
    pub phone_key: Pubkey,
    pub watch_mint: Pubkey,
    pub trigger_kind: u8,
    pub threshold_bps: u16,
    pub window_secs: u32,
    pub amount: u64,
}

#[derive(Accounts)]
pub struct CreateGuard<'info> {
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Account<'info, Config>,
    #[account(
        init,
        payer = owner,
        space = 8 + Guard::INIT_SPACE,
        seeds = [GUARD_SEED, token_account.key().as_ref()],
        bump
    )]
    pub guard: Account<'info, Guard>,
    #[account(
        mut,
        token::mint = mint,
        token::authority = owner,
    )]
    pub token_account: Account<'info, TokenAccount>,
    pub mint: Account<'info, Mint>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Rescue<'info> {
    #[account(
        mut,
        seeds = [GUARD_SEED, guard.token_account.as_ref()],
        bump = guard.bump,
    )]
    pub guard: Account<'info, Guard>,
    /// Exists only if `relay_authority` registered: the PDA is derived from its key.
    #[account(
        mut,
        seeds = [RELAY_SEED, relay_authority.key().as_ref()],
        bump = relay.bump,
        constraint = relay.authority == relay_authority.key() @ FailsafeError::NotARelay,
    )]
    pub relay: Account<'info, Relay>,
    pub relay_authority: Signer<'info>,
    #[account(
        mut,
        address = guard.token_account @ FailsafeError::WrongTokenAccount,
    )]
    pub token_account: Account<'info, TokenAccount>,
    #[account(address = guard.mint @ FailsafeError::WrongMint)]
    pub mint: Account<'info, Mint>,
    /// The only place money can go: a token account of the guard's mint owned by the safe wallet.
    #[account(
        mut,
        token::mint = mint,
        constraint = safe_token_account.owner == guard.safe_wallet @ FailsafeError::NotSafeWallet,
    )]
    pub safe_token_account: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct CancelGuard<'info> {
    #[account(
        mut,
        seeds = [GUARD_SEED, guard.token_account.as_ref()],
        bump = guard.bump,
        has_one = owner @ FailsafeError::NotOwner,
    )]
    pub guard: Account<'info, Guard>,
    pub owner: Signer<'info>,
}

#[derive(Accounts)]
pub struct CancelGuardByPhone<'info> {
    #[account(
        mut,
        seeds = [GUARD_SEED, guard.token_account.as_ref()],
        bump = guard.bump,
    )]
    pub guard: Account<'info, Guard>,
    /// Optional: the submitting relay, to credit it in its stats.
    #[account(
        mut,
        seeds = [RELAY_SEED, submitter.key().as_ref()],
        bump = relay.bump,
    )]
    pub relay: Option<Account<'info, Relay>>,
    pub submitter: Signer<'info>,
    /// CHECK: verified by address to be the instructions sysvar.
    #[account(address = ix_sysvar::ID)]
    pub instructions: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct CloseGuard<'info> {
    #[account(
        mut,
        close = owner,
        seeds = [GUARD_SEED, guard.token_account.as_ref()],
        bump = guard.bump,
        has_one = owner @ FailsafeError::NotOwner,
        has_one = token_account @ FailsafeError::WrongTokenAccount,
    )]
    pub guard: Account<'info, Guard>,
    #[account(mut)]
    pub token_account: Account<'info, TokenAccount>,
    #[account(mut)]
    pub owner: Signer<'info>,
    pub token_program: Program<'info, Token>,
}

// ---------------------------------------------------------------- state

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub open_registry: bool,
    pub relay_count: u32,
    pub guard_count: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Relay {
    pub authority: Pubkey,
    #[max_len(20)]
    pub sms_number: String,
    pub registered_at: i64,
    pub rescue_count: u32,
    pub cancel_count: u32,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Guard {
    pub owner: Pubkey,
    pub token_account: Pubkey,
    pub mint: Pubkey,
    pub safe_wallet: Pubkey,
    /// Ed25519 key held on the user's phone. Can only cancel; never moves funds.
    pub phone_key: Pubkey,
    /// Token whose CoinGecko data drives the trigger (mainnet mint; on devnet the
    /// protected asset differs from the watched one).
    pub watch_mint: Pubkey,
    pub trigger_kind: u8,
    pub threshold_bps: u16,
    pub window_secs: u32,
    pub amount: u64,
    pub status: u8,
    pub nonce: u64,
    pub created_at: i64,
    pub closed_by: Pubkey,
    pub reason_code: u8,
    pub bump: u8,
}

#[repr(u8)]
pub enum GuardStatus {
    Active = 0,
    Cancelled = 1,
    Rescued = 2,
}

/// 0 liquidity pulled, 1 top holder dump, 2 price drop, 3 price move either way (test guards).
pub struct TriggerKind;
impl TriggerKind {
    pub const LIQUIDITY_PULL: u8 = 0;
    pub const HOLDER_DUMP: u8 = 1;
    pub const PRICE_DROP: u8 = 2;
    pub const PRICE_MOVE: u8 = 3;
    pub const MAX: u8 = 3;
}

// ---------------------------------------------------------------- events

#[event]
pub struct RelayRegistered {
    pub relay: Pubkey,
    pub authority: Pubkey,
}
#[event]
pub struct RelayUpdated {
    pub relay: Pubkey,
    pub authority: Pubkey,
}
#[event]
pub struct GuardCreated {
    pub guard: Pubkey,
    pub owner: Pubkey,
    pub watch_mint: Pubkey,
    pub trigger_kind: u8,
    pub threshold_bps: u16,
}
#[event]
pub struct GuardRescued {
    pub guard: Pubkey,
    pub relay: Pubkey,
    pub amount: u64,
    pub destination: Pubkey,
    pub reason_code: u8,
}
#[event]
pub struct GuardCancelled {
    pub guard: Pubkey,
    pub by_phone: bool,
}
#[event]
pub struct GuardClosed {
    pub guard: Pubkey,
}

#[error_code]
pub enum FailsafeError {
    #[msg("Relay registry is closed; admin must co-sign")]
    RegistryClosed,
    #[msg("SMS number too long")]
    SmsNumberTooLong,
    #[msg("Amount must be greater than zero")]
    ZeroAmount,
    #[msg("Amount exceeds token balance")]
    AmountExceedsBalance,
    #[msg("Invalid trigger parameters")]
    BadTrigger,
    #[msg("Safe wallet must differ from the owner")]
    SafeWalletIsOwner,
    #[msg("Guard is not active")]
    GuardNotActive,
    #[msg("Signer is not a registered relay")]
    NotARelay,
    #[msg("Token account does not match the guard")]
    WrongTokenAccount,
    #[msg("Mint does not match the guard")]
    WrongMint,
    #[msg("Destination is not owned by the guard's safe wallet")]
    NotSafeWallet,
    #[msg("Guard is no longer the delegate of the token account")]
    DelegateRevoked,
    #[msg("Nothing to rescue")]
    NothingToRescue,
    #[msg("Signer is not the guard owner")]
    NotOwner,
    #[msg("Missing Ed25519 verification instruction")]
    MissingEd25519Ix,
    #[msg("Malformed Ed25519 verification instruction")]
    BadEd25519Ix,
    #[msg("Signature is not from the guard's phone key")]
    WrongPhoneKey,
    #[msg("Signed message is not this guard's cancel message")]
    WrongCancelMessage,
}
