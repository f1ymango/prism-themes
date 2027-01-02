// The cell beside the prompt that pauses and plays a live wallpaper (Desktop, Claude Code 2.1.331+). A BesidePrompt
// cell draws only Box, Text and Client, so this Client draws the label and posts a click to the hooks module, whose
// ui.message hook does what /prism motion on|off does (register.tsx).
import type { ClientSurface } from 'claude-code'

export type MotionChipProps = { label: string; motion: 'on' | 'off' }

export default function MotionChip(props: MotionChipProps, surface: ClientSurface<{ hover: boolean }>) {
  const { Text } = surface.elements
  surface.onPointer(e => {
    if (e.type === 'enter' || e.type === 'leave') surface.setState({ hover: e.type === 'enter' })
    else if (e.type === 'up' && e.button === 'left') surface.post({ motion: props.motion })
  })
  return <Text dimColor={!surface.state?.hover}>{props.label}</Text>
}
