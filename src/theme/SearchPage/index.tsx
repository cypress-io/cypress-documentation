import React from 'react'
import SearchPage from '@theme-original/SearchPage'
import type SearchPageType from '@theme/SearchPage'
import type { WrapperProps } from '@docusaurus/types'

type Props = WrapperProps<typeof SearchPageType>

// The heading and input repeat the visitor's query, so this page stays masked inside the unmasked app (theme/Root).
export default function SearchPageWrapper(props: Props) {
  return (
    <div className="fs-mask contents">
      <SearchPage {...props} />
    </div>
  )
}
