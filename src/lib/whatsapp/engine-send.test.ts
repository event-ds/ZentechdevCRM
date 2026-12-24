import { describe, expect, it, vi } from 'vitest'
import { persistFailedBotMessage } from './engine-send'

describe('persistFailedBotMessage', () => {
  it('inserts a failed bot row with Meta error fields', async () => {
    const insert = vi.fn(async () => ({ error: null }))
    const db = { from: vi.fn(() => ({ insert })) } as never
    const err = Object.assign(new Error('Business Account locked'), {
      code: 131031,
      details: 'Account locked',
    })
    await persistFailedBotMessage(db, {
      conversationId: 'conv-1',
      row: { content_type: 'text', content_text: 'hello', status: 'sent' },
      error: err,
    })
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        conversation_id: 'conv-1',
        sender_type: 'bot',
        content_text: 'hello',
        message_id: null,
        status: 'failed',
        error_code: 131031,
        error_title: 'Business Account locked',
        error_details: 'Account locked',
      }),
    )
  })

  it('never throws when insert fails', async () => {
    const db = {
      from: vi.fn(() => ({
        insert: vi.fn(async () => ({ error: { message: 'db down' } })),
      })),
    } as never
    await expect(
      persistFailedBotMessage(db, {
        conversationId: 'c',
        row: {},
        error: new Error('x'),
      }),
    ).resolves.toBeUndefined()
  })
})
