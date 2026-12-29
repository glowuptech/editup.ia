import {Composition, registerRoot} from 'remotion'
import {EditUpComposition, type RemotionCompositionProps} from '../components/editup/remotion-composition'

type Metadata = {width: number; height: number; fps: number; durationInFrames: number}
type RootProps = RemotionCompositionProps & {metadata: Metadata}

const defaults: RootProps = {
  clips: [],
  tracks: [],
  media: [],
  width: 1920,
  height: 1080,
  staticAssets: true,
  metadata: {width: 1920, height: 1080, fps: 30, durationInFrames: 1},
}

function RootComposition(props: RootProps) {
  return <EditUpComposition {...props} />
}

function RemotionRoot() {
  return <Composition
    id="EditUp"
    component={RootComposition}
    width={1920}
    height={1080}
    fps={30}
    durationInFrames={1}
    defaultProps={defaults}
    calculateMetadata={({props}) => ({
      width: props.metadata.width,
      height: props.metadata.height,
      fps: props.metadata.fps,
      durationInFrames: props.metadata.durationInFrames,
    })}
  />
}

registerRoot(RemotionRoot)
