import type { Metadata, Viewport } from 'next'
import { TooltipProvider } from '@/components/ui/tooltip'
import './globals.css'
import './settings.css'


export const metadata: Metadata = {
  title: 'EditUp.IA — Edição de vídeo assistida por IA',
  description:
    'Editor de vídeo profissional com timeline multifaixas, copiloto de IA e composições programáticas.',
}

export const viewport: Viewport = {
  themeColor: '#0e0e10',
  colorScheme: 'dark',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html
      lang="pt-BR"
      className="dark bg-background"
    >
      <body className="font-sans antialiased">
        <TooltipProvider delay={400}>{children}</TooltipProvider>
      </body>
    </html>
  )
}
