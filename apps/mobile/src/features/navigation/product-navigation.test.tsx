import path from 'node:path'

import { createCanvas, GlobalFonts } from '@napi-rs/canvas'
import { I18nextProvider, useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'
import { StyleSheet, Text } from 'react-native'
import { router, Slot } from 'expo-router'
import { act, fireEvent, renderRouter, screen, within } from 'expo-router/testing-library'

import AuthenticatedLayout from '@/app/(app)/_layout'
import { contentGutter } from '@/components/ui/content-column'
import { FloatingActionButton } from '@/components/ui/floating-action-button'
import { foundationResources, initMobileI18n } from '@/lib/i18n'

import { ProductNavigation } from './product-navigation'

jest.mock('@/components/providers/authenticated-route-boundary', () => ({
  AuthenticatedRouteBoundary: ({ children }: { children: ReactNode }) => children,
}))

jest.mock('@/features/onboarding/onboarding-gate', () => ({
  OnboardingGate: ({ children }: { children: ReactNode }) => children,
}))

jest.mock('@/features/security/app-lock-gate', () => ({
  AppLockGate: ({ children }: { children: ReactNode }) => children,
}))

// The window the floating action button lines up in (the tabs take `availableWidth`).
const mockWindow = { width: 390, height: 844, scale: 3, fontScale: 1 }
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: () => mockWindow,
}))

async function renderShell(width: number, locale = 'en') {
  const i18n = await initMobileI18n(locale)
  const Root = () => <I18nextProvider i18n={i18n}><Slot /></I18nextProvider>
  const Layout = () => {
    const { t } = useTranslation()
    return <ProductNavigation labels={{ home: t('navigation.home'), accounts: t('navigation.accounts'), budgets: t('navigation.budgets'), portfolio: t('navigation.portfolio'), more: t('navigation.more') }} availableWidth={width} />
  }
  const router = await renderRouter({
    _layout: Root,
    '(app)/_layout': AuthenticatedLayout,
    '(app)/(tabs)/_layout': Layout,
    '(app)/(tabs)/index': () => <><Text>home screen</Text><FloatingActionButton accessibilityLabel="Add on home" aboveTabBar onPress={() => {}} /></>,
    '(app)/(tabs)/accounts': () => <Text>accounts screen</Text>,
    '(app)/(tabs)/budgets': () => <Text>budgets screen</Text>,
    '(app)/goals/index': () => <Text>goals screen</Text>,
    '(app)/(tabs)/portfolio': () => <Text>portfolio screen</Text>,
    '(app)/(tabs)/more': () => <Text>more screen</Text>,
    '(app)/accounts/[accountId]': () => <><Text>account detail screen</Text><FloatingActionButton accessibilityLabel="Add on detail" onPress={() => {}} /></>,
    '(app)/portfolio/[portfolioId]': () => <Text>portfolio detail screen</Text>,
    '(app)/settings/profile': () => <Text>profile screen</Text>,
    '(app)/settings/subscription-status': () => <Text>subscription screen</Text>,
  }, { initialUrl: '/' })
  return { getPathname: router.getPathname }
}

describe('ProductNavigation', () => {
  it('renders exactly five narrow tabs and follows router selection', async () => {
    const router = await renderShell(320)
    const bar = screen.getByTestId('product-bottom-bar')
    expect(within(bar).getAllByRole('tab')).toHaveLength(5)
    expect(screen.queryByTestId('product-rail')).not.toBeOnTheScreen()
    expect(screen.getByRole('tab', { name: 'Home' }).props.accessibilityState).toMatchObject({ selected: true })
    for (const label of ['Home', 'Accounts', 'Budgets', 'Portfolio', 'More']) {
      const target = within(bar).getByRole('tab', { name: label })
      const style = StyleSheet.flatten(target.props.style)
      expect(style.minHeight).toBeGreaterThanOrEqual(64)
      expect(style.minWidth).toBeGreaterThanOrEqual(44)
      const text = within(target).getByText(label)
      expect(text.props.allowFontScaling).not.toBe(false)
      expect(text.props.numberOfLines).toBe(1)
      expect(text.props.adjustsFontSizeToFit).toBe(true)
      expect(text.props.minimumFontScale).toBeGreaterThanOrEqual(0.6)
      expect(text.props.minimumFontScale).toBeLessThan(1)
      expect(StyleSheet.flatten(text.props.style)).toMatchObject({ alignSelf: 'stretch', textAlign: 'center' })
    }
    await fireEvent.press(screen.getByRole('tab', { name: 'Accounts' }))
    expect(router.getPathname()).toBe('/accounts')
    expect(screen.getByRole('tab', { name: 'Accounts' }).props.accessibilityState).toMatchObject({ selected: true })
    await fireEvent.press(screen.getByRole('tab', { name: 'Budgets' }))
    expect(router.getPathname()).toBe('/budgets')
    expect(screen.getByRole('tab', { name: 'Budgets' }).props.accessibilityState).toMatchObject({ selected: true })
    await fireEvent.press(screen.getByRole('tab', { name: 'Portfolio' }))
    expect(router.getPathname()).toBe('/portfolio')
    expect(screen.getByRole('tab', { name: 'Portfolio' }).props.accessibilityState).toMatchObject({ selected: true })
    await fireEvent.press(screen.getByRole('tab', { name: 'More' }))
    expect(router.getPathname()).toBe('/more')
    expect(screen.getByRole('tab', { name: 'More' }).props.accessibilityState).toMatchObject({ selected: true })
  })

  it('renders one scrollable wide rail with five 44dp targets', async () => {
    await renderShell(768)
    const rail = screen.getByTestId('product-rail')
    expect(screen.queryByTestId('product-bottom-bar')).not.toBeOnTheScreen()
    expect(within(rail).getAllByRole('tab')).toHaveLength(5)
    expect(StyleSheet.flatten(rail.props.contentContainerStyle).flexGrow).toBe(1)
    for (const label of ['Home', 'Accounts', 'Budgets', 'Portfolio', 'More']) {
      const target = within(rail).getByRole('tab', { name: label })
      const style = StyleSheet.flatten(target.props.style)
      expect(style.minHeight).toBeGreaterThanOrEqual(44)
      expect(style.minWidth).toBeGreaterThanOrEqual(44)
      const text = within(target).getByText(label)
      expect(text.props.allowFontScaling).not.toBe(false)
      expect(text.props.numberOfLines).toBeUndefined()
      expect(text.props.adjustsFontSizeToFit).toBeUndefined()
    }
  })

  it.each(
    Object.entries(foundationResources).flatMap(([locale, { translation }]) => {
      const labels = [
        translation.navigation.home,
        translation.navigation.accounts,
        translation.navigation.budgets,
        translation.navigation.portfolio,
        translation.navigation.more,
      ]
      return [
        [locale, 360, labels] as const,
        [locale, 375, labels] as const,
      ]
    }),
  )('keeps all five %s bottom tab labels single-line and auto-fitting at %idp', async (locale, width, expectedLabels) => {
    await renderShell(width, locale)
    const bar = screen.getByTestId('product-bottom-bar')
    expect(within(bar).getAllByRole('tab')).toHaveLength(5)
    for (const label of expectedLabels) {
      const target = within(bar).getByRole('tab', { name: label })
      const text = within(target).getByText(label)
      expect(text.props.allowFontScaling).not.toBe(false)
      expect(text.props.numberOfLines).toBe(1)
      expect(text.props.adjustsFontSizeToFit).toBe(true)
      expect(text.props.minimumFontScale).toBeGreaterThanOrEqual(0.6)
      expect(text.props.minimumFontScale).toBeLessThan(1)
      expect(StyleSheet.flatten(text.props.style)).toMatchObject({ alignSelf: 'stretch', textAlign: 'center' })
    }
  })

  it('fits every supported locale tab label on one line within 320pt, 360dp Android, and 375pt iPhone cells using Geist metrics', async () => {
    const geistFamily = 'GeistTabMeasure'
    GlobalFonts.registerFromPath(path.resolve(__dirname, '../../../assets/fonts/Geist-Variable.ttf'), geistFamily)
    const ctx = createCanvas(400, 100).getContext('2d')

    await renderShell(360, 'es')
    const bar = screen.getByTestId('product-bottom-bar')
    const sampleTarget = within(bar).getByRole('tab', { name: 'Presupuestos' })
    const sampleText = within(sampleTarget).getByText('Presupuestos')
    const targetStyle = StyleSheet.flatten(sampleTarget.props.style)
    const textStyle = StyleSheet.flatten(sampleText.props.style)

    const paddingHorizontal = Number(targetStyle.paddingHorizontal ?? 0)
    const baseFontSize = Number(textStyle.fontSize)
    const minFontScale = Number(sampleText.props.minimumFontScale)

    for (const screenWidth of [320, 360, 375]) {
      const availableCellWidth = screenWidth / 5 - paddingHorizontal * 2
      for (const [locale, { translation }] of Object.entries(foundationResources)) {
        const labels = [
          translation.navigation.home,
          translation.navigation.accounts,
          translation.navigation.budgets,
          translation.navigation.portfolio,
          translation.navigation.more,
        ]
        for (const label of labels) {
          for (const weight of [400, 500]) {
            ctx.font = `${weight} ${baseFontSize * minFontScale}px ${geistFamily}`
            const minScaledWidth = ctx.measureText(label).width
            expect({
              locale,
              screenWidth,
              label,
              weight,
              fitsAtMinScale: minScaledWidth <= availableCellWidth,
            }).toEqual({
              locale,
              screenWidth,
              label,
              weight,
              fitsAtMinScale: true,
            })
          }
        }
      }
    }
  })

  it('pushes account detail outside the tab bar without creating a third destination', async () => {
    const rendered = await renderShell(390)
    await act(() => router.navigate('/accounts/42'))
    expect(rendered.getPathname()).toBe('/accounts/42')
    expect(screen.getByText('account detail screen')).toBeOnTheScreen()
    expect(screen.queryByTestId('product-bottom-bar')).not.toBeOnTheScreen()
    expect(screen.queryAllByRole('tab')).toHaveLength(0)
  })

  it('pushes portfolio detail outside the adaptive navigation', async () => {
    const rendered = await renderShell(320)
    await act(() => router.navigate('/portfolio/42'))
    expect(rendered.getPathname()).toBe('/portfolio/42')
    expect(screen.getByText('portfolio detail screen')).toBeOnTheScreen()
    expect(screen.queryAllByRole('tab')).toHaveLength(0)
  })

  it.each([
    ['/settings/profile', 'profile screen'],
    ['/settings/subscription-status', 'subscription screen'],
  ])('keeps pushed self route %s outside tab navigation', async (path, text) => {
    await renderShell(390)
    await act(() => router.navigate(path as never))
    expect(screen.getByText(text)).toBeOnTheScreen()
    expect(screen.queryAllByRole('tab')).toHaveLength(0)
  })

  describe('content column', () => {
    const fabRight = (name: string) => StyleSheet.flatten(screen.getByRole('button', { name }).props.style).right

    afterEach(() => { mockWindow.width = 390; mockWindow.height = 844 })

    it.each([320, 390, 440])('keeps the add button in the corner of a %ipt phone, on a tab and on a pushed page', async (width) => {
      mockWindow.width = width
      await renderShell(width)
      expect(fabRight('Add on home')).toBe(16)
      await act(() => router.navigate('/accounts/42'))
      expect(fabRight('Add on detail')).toBe(16)
    })

    it.each([
      ['portrait', 1032, 1376],
      ['landscape', 1376, 1032],
    ])('lines the add button up with the column beside the rail and on a pushed page on an iPad 13" in %s', async (_, width, height) => {
      mockWindow.width = width
      mockWindow.height = height
      await renderShell(width)
      expect(screen.getByTestId('product-rail')).toBeOnTheScreen()
      expect(fabRight('Add on home')).toBe(16 + contentGutter(width - 220))
      await act(() => router.navigate('/accounts/42'))
      expect(screen.queryByTestId('product-rail')).not.toBeOnTheScreen()
      expect(fabRight('Add on detail')).toBe(16 + contentGutter(width))
    })
  })
})
