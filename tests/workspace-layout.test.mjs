import test from 'node:test'
import assert from 'node:assert/strict'
import {dragPane,fitPanes,paneMinimums,readWorkspaceLayout,timelineHeight} from '../lib/workspace-layout.mjs'

test('drag resizes adjacent panels while preserving total width and minimum dimensions',()=>{
  const widths=[205,340,272,463]
  assert.deepEqual(dragPane(widths,0,80),[285,260,272,463])
  assert.deepEqual(dragPane(widths,0,-500),[150,395,272,463])
  assert.deepEqual(dragPane(widths,2,500),[205,340,455,280])
  const smaller=fitPanes(widths.map(value=>value/1280),1024)
  assert.ok(smaller.every((value,index)=>value>=paneMinimums[index]))
  assert.ok(Math.abs(smaller.reduce((a,b)=>a+b,0)-1024)<0.001)
})

test('saved dimensions are validated and timeline resizing keeps room for the panels',()=>{
  assert.deepEqual(readWorkspaceLayout({getItem:()=>'{invalid'}),{})
  assert.deepEqual(readWorkspaceLayout({getItem:()=>JSON.stringify({ratios:[-1,1,1,1],timeline:220})}),
    {ratios:undefined,timeline:220})
  const layout={ratios:[0.15,0.35,0.2,0.3],timeline:250}
  assert.deepEqual(readWorkspaceLayout({getItem:()=>JSON.stringify(layout)}),layout)
  assert.equal(timelineHeight(2000,650),313)
  assert.equal(timelineHeight(10,650),140)
})
