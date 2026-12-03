import { act, fireEvent, render, screen } from '@testing-library/react-native'
import { DeviceEventEmitter, Keyboard, ScrollView, StyleSheet, Text, TextInput, type KeyboardEvent } from 'react-native'

import { OptionSheet, Sheet } from './sheet'

const mockWindow = { width: 1032, height: 1376, scale: 2, fontScale: 1 }
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}))

function setWindow(width: number, height: number) {
  mockWindow.width = width
  mockWindow.height = height
}

/** A keyboard frame as iOS reports it: `height` points tall, docked on the bottom edge unless `top` says otherwise. */
function keyboardEvent(height: number, top = mockWindow.height - height): KeyboardEvent {
  return {
    duration: 0,
    easing: 'keyboard',
    startCoordinates: { screenX: 0, screenY: mockWindow.height, width: mockWindow.width, height: 0 },
    endCoordinates: { screenX: 0, screenY: top, width: mockWindow.width, height },
  }
}

type KeyboardEventName = 'keyboardWillShow' | 'keyboardDidShow' | 'keyboardWillChangeFrame' | 'keyboardWillHide'

/** Sends iOS's keyboard notifications in order, and lets the sheet read the frame a tick later. */
async function keyboard(...events: [KeyboardEventName, KeyboardEvent][]) {
  await act(async () => {
    for (const [name, event] of events) DeviceEventEmitter.emit(name, event)
    jest.runOnlyPendingTimers()
  })
}

const showKeyboard = (height: number) =>
  keyboard(['keyboardWillChangeFrame', keyboardEvent(height)], ['keyboardWillShow', keyboardEvent(height)])

// The 403pt software keyboard of an iPad 13" in portrait, and the 68.5pt frame iPadOS reports for
// a hardware keyboard's shortcut bar; both measured on the simulator.
const IPAD_KEYBOARD = 403
const SHORTCUT_BAR = 68.5

let focused: { measureLayout: jest.Mock } | null = null

/** Where a sheet's panel rests: the scrim's padding is how far it sits above the window's bottom edge. */
function liftOf(dismissLabel: string): number {
  const scrim = screen.getByLabelText(dismissLabel).parent
  return (StyleSheet.flatten(scrim?.props.style).paddingBottom as number | undefined) ?? 0
}

describe('a bottom sheet and the keyboard', () => {
  beforeEach(() => {
    jest.useFakeTimers()
    focused = null
    jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockImplementation(() => focused as never)
    jest.spyOn(Keyboard, 'isVisible').mockReturnValue(false)
  })

  afterEach(() => {
    jest.useRealTimers()
    jest.restoreAllMocks()
    setWindow(1032, 1376)
  })

  const renderSheet = () =>
    render(
      <Sheet onClose={() => {}} testID="panel" title="Filters" visible>
        <TextInput accessibilityLabel="Merchant" />
      </Sheet>,
    )

  it('rests on the bottom edge with no keyboard', async () => {
    await renderSheet()
    expect(liftOf('Filters')).toBe(0)
  })

  it('puts nothing between the scrim and the panel, so the panel ends on the scrim’s bottom edge', async () => {
    // The panel's maxHeight is a percentage. Inside a wrapper sized to its content it was a share of
    // that content, and the rest of the wrapper showed under the panel as a ~120pt gap on an iPad.
    await renderSheet()
    expect(screen.getByTestId('panel').parent).toBe(screen.getByLabelText('Filters').parent)
  })

  it.each([
    ['a hardware keyboard’s shortcut bar', SHORTCUT_BAR],
    ['a software keyboard', IPAD_KEYBOARD],
  ])('stays on the bottom edge when iPadOS reports %s with nothing focused', async (_, height) => {
    await renderSheet()
    await showKeyboard(height)
    await keyboard(['keyboardDidShow', keyboardEvent(height)])
    expect(liftOf('Filters')).toBe(0)
  })

  it('rises onto the software keyboard while a field in it has focus, and comes back down when it hides', async () => {
    await renderSheet()
    focused = { measureLayout: jest.fn() }
    await showKeyboard(IPAD_KEYBOARD)
    expect(liftOf('Filters')).toBe(IPAD_KEYBOARD)

    await keyboard(['keyboardWillChangeFrame', keyboardEvent(IPAD_KEYBOARD, mockWindow.height)], ['keyboardWillHide', keyboardEvent(IPAD_KEYBOARD, mockWindow.height)])
    expect(liftOf('Filters')).toBe(0)
  })

  it('rises when the field’s focus reaches it only after the keyboard has shown', async () => {
    await renderSheet()
    await showKeyboard(IPAD_KEYBOARD)
    expect(liftOf('Filters')).toBe(0)
    focused = { measureLayout: jest.fn() }
    await keyboard(['keyboardDidShow', keyboardEvent(IPAD_KEYBOARD)])
    expect(liftOf('Filters')).toBe(IPAD_KEYBOARD)
  })

  it('rises onto an iPhone keyboard in landscape as far as the keyboard covers the window', async () => {
    setWindow(874, 402)
    await renderSheet()
    focused = { measureLayout: jest.fn() }
    await showKeyboard(209)
    expect(liftOf('Filters')).toBe(209)
  })

  it('comes back down when a hardware keyboard connects while a field has focus', async () => {
    // What the simulator sends: the shortcut bar's frame, then "will hide" for the software keyboard.
    await renderSheet()
    focused = { measureLayout: jest.fn() }
    await showKeyboard(IPAD_KEYBOARD)
    await keyboard(['keyboardWillChangeFrame', keyboardEvent(SHORTCUT_BAR)], ['keyboardWillHide', keyboardEvent(SHORTCUT_BAR)])
    expect(liftOf('Filters')).toBe(0)
  })

  it('rises at once when it opens over a keyboard that is already up for a focused field', async () => {
    jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true)
    jest.spyOn(Keyboard, 'metrics').mockReturnValue(keyboardEvent(IPAD_KEYBOARD).endCoordinates)
    focused = { measureLayout: jest.fn() }
    await renderSheet()
    expect(liftOf('Filters')).toBe(IPAD_KEYBOARD)
  })

  it('stays on the bottom edge when it opens over a keyboard that is up with nothing focused', async () => {
    jest.spyOn(Keyboard, 'isVisible').mockReturnValue(true)
    jest.spyOn(Keyboard, 'metrics').mockReturnValue(keyboardEvent(IPAD_KEYBOARD).endCoordinates)
    await renderSheet()
    expect(liftOf('Filters')).toBe(0)
  })

  it('stays on the bottom edge under a floating keyboard', async () => {
    await renderSheet()
    focused = { measureLayout: jest.fn() }
    await showKeyboard(280)
    await keyboard(['keyboardWillChangeFrame', keyboardEvent(280, 500)])
    expect(liftOf('Filters')).toBe(0)
  })

  it('keeps an option sheet on the bottom edge under a shortcut bar while no text field has focus', async () => {
    await render(<OptionSheet dismissLabel="Close sort" onClose={() => {}} onSelect={() => {}} options={[{ value: 'a', label: 'A' }]} title="Sort" visible />)
    await showKeyboard(SHORTCUT_BAR)
    expect(liftOf('Close sort')).toBe(0)
  })

  it('scrolls the focused field back into view when the keyboard shortens the panel', async () => {
    const scrollTo = jest.spyOn(ScrollView.prototype as unknown as { scrollTo: (options: { y: number }) => void }, 'scrollTo')
    jest.spyOn(ScrollView.prototype as unknown as { getInnerViewRef: () => object }, 'getInnerViewRef').mockReturnValue({})
    // A field 40pt tall, 600pt down the sheet's content.
    const field = { top: 600, height: 40 }
    focused = { measureLayout: jest.fn((_relativeTo, onSuccess: (x: number, y: number, w: number, h: number) => void) => onSuccess(0, field.top, 760, field.height)) }
    await render(
      <Sheet onClose={() => {}} testID="panel" title="Filters" visible>
        <Text>Body</Text>
      </Sheet>,
    )
    const scroller = screen.getByTestId('panel').children.find((child) => typeof child !== 'string' && child.props.onScroll)
    if (!scroller || typeof scroller === 'string') throw new Error('The sheet has no scroll view')
    const layout = (height: number) => fireEvent(scroller, 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 760, height } } })

    await layout(900)
    expect(scrollTo).not.toHaveBeenCalled()

    await layout(450)
    const { y } = scrollTo.mock.calls[0]?.[0] as { y: number }
    expect(y).toBeLessThanOrEqual(field.top)
    expect(y + 450).toBeGreaterThanOrEqual(field.top + field.height)
  })
})
