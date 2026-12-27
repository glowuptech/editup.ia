import {fromLegacy as restoreLegacy,legacyAssets as buildLegacyAssets,toLegacy as buildLegacy} from './legacy-bridge-core.mjs'
import {type Clip,type Track,makeProps} from './types'
import type {MediaAsset} from './store'

export function toLegacy(input:{name:string;aspect:string;clips:Clip[];tracks:Track[]}) {
  return buildLegacy(input)
}

export function fromLegacy(legacy:{clips:Array<Record<string,any>>},old:Clip[],tracks:Track[]=[]):Clip[] {
  return restoreLegacy(legacy,old,tracks,makeProps)
}

export function legacyAssets(media:MediaAsset[]) {
  return buildLegacyAssets(media)
}
