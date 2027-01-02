/** @type {import('next').NextConfig} */
const config={
  serverExternalPackages:['@remotion/bundler','@remotion/renderer'],
  outputFileTracingIncludes:{
    '/api/editing-skills':['./node_modules/ffmpeg-static/ffmpeg'],
    '/api/ai-first/render':[
      './assets/fonts/**/*',
      './node_modules/ffmpeg-static/ffmpeg',
      './node_modules/ffprobe-static/bin/linux/x64/ffprobe',
      './remotion/**/*',
      './components/editup/**/*',
      './lib/**/*',
      './templates/**/*'
    ],
    '/api/export':[
      './assets/fonts/DejaVuSans-Bold.ttf',
      './node_modules/ffmpeg-static/ffmpeg',
      './node_modules/ffprobe-static/bin/linux/x64/ffprobe',
      './remotion/**/*',
      './templates/**/*'
    ]
  }
}

export default config
