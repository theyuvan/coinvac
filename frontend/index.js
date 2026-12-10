import './polyfill'
import { registerHeadlessSmsTask } from './modules/failsafe-sms'
import { engineForHeadless } from './lib/relay'

// An SMS that arrives while the app is closed boots JS just long enough for the relay to answer it.
registerHeadlessSmsTask(engineForHeadless)

import 'expo-router/entry'
