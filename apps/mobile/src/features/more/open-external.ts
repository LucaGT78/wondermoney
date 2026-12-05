import * as Linking from 'expo-linking'
import * as WebBrowser from 'expo-web-browser'
import type { TFunction } from 'i18next'
import { Alert } from 'react-native'

import { isApprovedExternalDestination, isExportDownloadDestination } from './link-policy'

/**
 * Opens an https page outside the app. iOS sometimes refuses `Linking.openURL` for an https page
 * ("Unable to open URL", #830, mostly on App Review devices), so a refusal opens the page in the
 * in-app browser instead. Rejects when both fail. Callers check the destination first.
 */
async function openOutsideApp(destination: string): Promise<void> {
  try {
    await Linking.openURL(destination)
  } catch {
    await WebBrowser.openBrowserAsync(destination)
  }
}

/**
 * Opens one of the approved https pages (`link-policy.ts`) outside the app, falling back to the
 * in-app browser when the system refuses it.
 *
 * Rejects before trying either when the destination is not approved, and when both fail. For a
 * caller with a failure state of its own (More, the access screen); a bare link uses
 * `openApprovedExternalOrAlert`.
 */
export async function openApprovedExternal(destination: string): Promise<void> {
  if (!isApprovedExternalDestination(destination)) throw new Error('Unapproved destination')
  await openOutsideApp(destination)
}

/**
 * `openApprovedExternal` for a link with no failure state of its own: it never rejects, opens
 * nothing for an unapproved destination, and when the page opens neither way tells the person
 * its address so they can open it themselves.
 */
export function openApprovedExternalOrAlert(destination: string, t: TFunction): Promise<void> {
  if (!isApprovedExternalDestination(destination)) return Promise.resolve()
  return openApprovedExternal(destination).catch(() => {
    Alert.alert(t('externalLink.failedTitle'), t('externalLink.failedMessage', { address: destination }))
  })
}

/**
 * Opens a ready data export's short-lived download link (`downloadUrl`) outside the app, under its
 * own rule (`isExportDownloadDestination`), not the approved-page list. Never rejects: when the
 * rule refuses the link, or neither the system nor the in-app browser opens it, it tells the
 * person the address instead, so they can open it themselves while it lasts.
 */
export async function openExportDownloadOrAlert(downloadUrl: string, apiBaseUrl: string | null, t: TFunction): Promise<void> {
  try {
    if (!isExportDownloadDestination(downloadUrl, apiBaseUrl)) throw new Error('Unexpected download address')
    await openOutsideApp(downloadUrl)
  } catch {
    Alert.alert(t('security.dataExport.openFailedTitle'), t('security.dataExport.openFailedMessage', { address: downloadUrl }))
  }
}
