import React from 'react'
import { SupportAssistantProvider } from '@site/src/components/support-assistant'

// Wraps every page and survives client-side navigation, so the Support Assistant frame keeps its conversation.
//
// The Fullstory account is Private by Default, so text is masked unless an ancestor has fs-unmask. Docs content
// is public, so the app is unmasked here rather than on <body>: what's portaled to <body> stays masked, which
// keeps the DocSearch modal's typed queries and recent searches out of Fullstory. `contents` keeps the wrapper
// out of the layout.
export default function Root({ children }: { children: React.ReactNode }) {
  return (
    <div className="fs-unmask contents">
      <SupportAssistantProvider>{children}</SupportAssistantProvider>
    </div>
  )
}
