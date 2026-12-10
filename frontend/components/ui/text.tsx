import { Text, type TextProps } from 'react-native'
import { color, type as typeScale, type TypeName } from './theme'

export function T({ v = 'body', c = color.text, style, ...rest }: TextProps & { v?: TypeName; c?: string }) {
  return <Text {...rest} style={[typeScale[v], { color: c, fontVariant: ['tabular-nums'] }, style]} />
}
