import test from 'node:test'
import assert from 'node:assert/strict'
import {dragPane,fitPanes,paneMinimums,readWorkspaceLayout,timelineHeight,defaultTimelineHeight} from '../lib/workspace-layout.mjs'

test('drag resizes adjacent panels while preserving total width and minimum dimensions',()=>{
  const widths=[220,460,600]
  assert.deepEqual(dragPane(widths,0,80),[300,380,600])
  assert.deepEqual(dragPane(widths,0,-500),[160,520,600])
  assert.deepEqual(dragPane(widths,1,500),[220,740,320])
  const smaller=fitPanes(widths.map(value=>value/1280),1024)
  assert.ok(smaller.every((value,index)=>value>=paneMinimums[index]))
  assert.ok(Math.abs(smaller.reduce((a,b)=>a+b,0)-1024)<0.001)
})

test('saved dimensions are validated and timeline resizing keeps room for the panels',()=>{
  assert.deepEqual(readWorkspaceLayout({getItem:()=>'{invalid'}),{})
  assert.deepEqual(readWorkspaceLayout({getItem:()=>JSON.stringify({ratios:[-1,1,1],timeline:220})}),
    {ratios:undefined,timeline:220})
  const layout={ratios:[0.2,0.35,0.45],timeline:250}
  assert.deepEqual(readWorkspaceLayout({getItem:()=>JSON.stringify(layout)}),layout)
  assert.equal(timelineHeight(2000,650),313)
  assert.equal(timelineHeight(10,650),180)
  assert.equal(defaultTimelineHeight(900),306)
  assert.equal(defaultTimelineHeight(650),260)
})

test('vertical pane widths coexist with the regular workspace preference',()=>{
  const saved={ratios:[0.2,0.35,0.45],portraitRatios:[0.18,0.52,0.3],timeline:290}
  assert.deepEqual(readWorkspaceLayout({getItem:()=>JSON.stringify(saved)}),saved)
  assert.deepEqual(readWorkspaceLayout({getItem:()=>JSON.stringify({...saved,portraitRatios:[0.5]})}),
    {ratios:saved.ratios,timeline:290})
})
