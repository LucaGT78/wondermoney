import { fireEvent, render } from '@testing-library/react-native'
import { I18nextProvider } from 'react-i18next'

import { initMobileI18n } from '@/lib/i18n'

import { PairingConfirm } from './pairing-confirm'

const payload = { code: 'abcdefghijklmnop', server: 'https://api.example.test' }

const pairingFor = (pending: typeof payload | null) => ({
  cancel: jest.fn(),
  confirm: jest.fn(async () => 'paired' as const),
  pending,
})

async function renderSheet(pairing: ReturnType<typeof pairingFor>) {
  const i18n = await initMobileI18n('en')
  const view = await render(
    <I18nextProvider i18n={i18n}>
      <PairingConfirm pairing={pairing} />
    </I18nextProvider>,
  )
  return { pairing, view }
}

describe('PairingConfirm', () => {
  it('names the whole origin confirming would sign this phone in to, and it alone', async () => {
    const { view } = await renderSheet(pairingFor({ ...payload, server: 'http://192.168.1.10:3001' }))

    expect(view.getByRole('header', { name: 'Confirm this server' })).toBeOnTheScreen()
    expect(view.getAllByText(/192\.168\.1\.10/)).toHaveLength(1)
    expect(view.getByText('http://192.168.1.10:3001')).toBeOnTheScreen()
    expect(view.getByText('Confirming signs this phone in to the server above. Only confirm if you showed that pairing code there yourself.')).toBeOnTheScreen()
  })

  it('pairs only when Confirm is pressed', async () => {
    const { pairing, view } = await renderSheet(pairingFor(payload))

    expect(pairing.confirm).not.toHaveBeenCalled()
    await fireEvent.press(view.getByRole('button', { name: 'Confirm' }))

    expect(pairing.confirm).toHaveBeenCalledTimes(1)
    expect(pairing.cancel).not.toHaveBeenCalled()
  })

  it('drops the code when Cancel is pressed', async () => {
    const { pairing, view } = await renderSheet(pairingFor(payload))

    await fireEvent.press(view.getByRole('button', { name: 'Cancel' }))

    expect(pairing.cancel).toHaveBeenCalledTimes(1)
    expect(pairing.confirm).not.toHaveBeenCalled()
  })

  it('shows nothing at all without a code waiting for confirmation', async () => {
    const { view } = await renderSheet(pairingFor(null))

    expect(view.queryByRole('header', { name: 'Confirm this server' })).toBeNull()
    expect(view.queryByText(payload.server)).toBeNull()
  })
})
