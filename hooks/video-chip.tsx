// One answer to "Wallpaper moving?" beside the prompt (register.tsx): a word that posts itself when it is clicked.
import type { ClientSurface } from 'claude-code'

export type VideoChipProps = { label: string; moves: boolean }

export default function VideoChip(props: VideoChipProps, surface: ClientSurface<{ hover: boolean }>) {
  const { Text } = surface.elements
  surface.onPointer(e => {
    if (e.type === 'enter' || e.type === 'leave') surface.setState({ hover: e.type === 'enter' })
    else if (e.type === 'up' && e.button === 'left') surface.post({ moves: props.moves })
  })
  return <Text underline dimColor={!surface.state?.hover}>{props.label}</Text>
}
