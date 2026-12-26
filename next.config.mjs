/** @type {import('next').NextConfig} */
const config={
  outputFileTracingIncludes:{
    '/api/editing-skills':['./node_modules/ffmpeg-static/ffmpeg'],
    '/api/export':[
      './assets/fonts/DejaVuSans-Bold.ttf',
      './node_modules/ffmpeg-static/ffmpeg',
      './node_modules/ffprobe-static/bin/linux/x64/ffprobe'
    ]
  }
}

export default config
