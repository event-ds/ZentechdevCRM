import { describe, it, expect } from 'vitest'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import { AccountAvatar, DUKE_DEFAULT_AVATAR_SRC } from './account-avatar'

/**
 * Account-holder avatars: uploaded photo/logo overrides; no upload
 * (or a removed upload) shows the Duke default instead of initials.
 */
describe('AccountAvatar', () => {
  it('shows the Duke default when nothing is uploaded', () => {
    const html = renderToStaticMarkup(
      React.createElement(AccountAvatar, { src: null, alt: 'Asha Verma' }),
    )
    expect(html).toContain(DUKE_DEFAULT_AVATAR_SRC)
    expect(html).not.toContain('>AV<')
  })

  it('shows the Duke default for empty/blank src (removed upload)', () => {
    for (const src of [undefined, '', '   ']) {
      const html = renderToStaticMarkup(
        React.createElement(AccountAvatar, { src, alt: 'Asha' }),
      )
      expect(html).toContain(DUKE_DEFAULT_AVATAR_SRC)
    }
  })

  it('uploaded photo overrides the Duke default', () => {
    const html = renderToStaticMarkup(
      React.createElement(AccountAvatar, {
        src: 'https://example.com/logo.png',
        alt: 'Studio logo',
      }),
    )
    expect(html).toContain('https://example.com/logo.png')
  })

  it('renders the upload first; onError swaps a broken URL to Duke', () => {
    const html = renderToStaticMarkup(
      React.createElement(AccountAvatar, {
        src: 'https://example.com/broken.png',
        alt: 'Asha',
      }),
    )
    // First paint is the upload (no Duke flash); the component's
    // onError handler swaps to DUKE_DEFAULT_AVATAR_SRC if it fails.
    expect(html).toContain('https://example.com/broken.png')
    expect(html).not.toContain(DUKE_DEFAULT_AVATAR_SRC)
  })
})
