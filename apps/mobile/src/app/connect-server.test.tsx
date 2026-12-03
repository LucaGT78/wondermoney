import { fireEvent, render } from '@testing-library/react-native'
import { I18nextProvider } from 'react-i18next'

import { initMobileI18n } from '@/lib/i18n'

import ConnectServerRoute from './connect-server'

const mockPairing = {
  cancel: jest.fn(),
  confirm: jest.fn(),
  minAppVersion: null as string | null,
  pending: null as null | { code: string; server: string },
  request: jest.fn(),
  reset: jest.fn(),
  status: 'idle',
}

jest.mock('expo-router', () => ({
  useRouter: () => ({ canGoBack: () => true, back: jest.fn() }),
}))

jest.mock('@/features/auth/use-pairing', () => ({
  usePairing: () => mockPairing,
}))

jest.mock('@/components/providers/server-switch-provider', () => ({
  useServerSwitch: () => ({ apiBaseUrl: 'https://api.example.test', usesDefaultServer: true, switchServer: jest.fn() }),
}))

jest.mock('@/features/auth/scan-pairing-qr', () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { Pressable, Text } = require('react-native')
  return {
    ScanPairingQr: ({ onScanned, visible }: { onScanned: (payload: { code: string; server: string }) => void; visible: boolean }) => (
      visible ? (
        <Pressable
          accessibilityLabel="mock-camera"
          accessibilityRole="button"
          onPress={() => onScanned({ code: 'abcdefghijklmnop', server: 'https://api.example.test' })}
        >
          <Text>camera-open</Text>
        </Pressable>
      ) : null
    ),
  }
})

async function renderRoute() {
  const i18n = await initMobileI18n('en')
  return render(<I18nextProvider i18n={i18n}><ConnectServerRoute /></I18nextProvider>)
}

describe('ConnectServerRoute', () => {
  beforeEach(() => {
    mockPairing.status = 'idle'
    mockPairing.pending = null
    mockPairing.confirm.mockReset()
    mockPairing.request.mockReset()
  })

  it('takes a server address and names the one in use', async () => {
    const view = await renderRoute()
    expect(view.getByRole('header', { name: 'Connect your server' })).toBeOnTheScreen()
    expect(view.getByLabelText('Server address')).toBeOnTheScreen()
    expect(view.getByRole('button', { name: 'Connect' })).toBeOnTheScreen()
    expect(view.getByText('Server: api.example.test')).toBeOnTheScreen()
    expect(view.queryByRole('button', { name: 'Cancel' })).toBeNull()
  })

  it('says what the pairing code is before opening the camera', async () => {
    const view = await renderRoute()
    expect(view.getByText(/open Settings → Security/)).toBeOnTheScreen()
    expect(view.queryByText('camera-open')).toBeNull()

    await fireEvent.press(view.getByRole('button', { name: 'Scan pairing code' }))
    expect(view.getByText('camera-open')).toBeOnTheScreen()
  })

  it('holds a scanned code for confirmation instead of connecting by itself', async () => {
    const view = await renderRoute()
    await fireEvent.press(view.getByRole('button', { name: 'Scan pairing code' }))
    await fireEvent.press(view.getByLabelText('mock-camera'))

    expect(mockPairing.request).toHaveBeenCalledWith({ code: 'abcdefghijklmnop', server: 'https://api.example.test' })
    expect(mockPairing.confirm).not.toHaveBeenCalled()
  })

  it('says when a pairing is under way', async () => {
    mockPairing.status = 'pairing'
    const view = await renderRoute()
    expect(view.getByRole('alert', { name: 'Connecting to the server…' })).toBeOnTheScreen()
  })
})
