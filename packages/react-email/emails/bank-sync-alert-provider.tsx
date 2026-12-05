import BankSyncAlertEmail, { type BankSyncAlertEmailProps } from "../src/templates/bank-sync-alert";

/** Syncs keep failing because Enable Banking says the household's application is not active. */
function BankSyncAlertProviderPreview(props: BankSyncAlertEmailProps) {
  return <BankSyncAlertEmail {...props} />;
}

BankSyncAlertProviderPreview.PreviewProps = {
  language: "en",
  firstName: "Marta",
  kind: "sync_failing",
  action: "fix-provider-application",
  bankName: "Example Bank",
  failingSinceDate: "3 November",
  reconnectUrl: "https://app.wonder.money/en/settings?tab=connections",
  bankProviderUrl: "https://app.wonder.money/en/settings?tab=bank-provider",
  settingsUrl: "https://app.wonder.money/en/settings?tab=notifications",
  unsubscribeUrl: "https://app.wonder.money/en/unsubscribe?token=EXAMPLE",
} satisfies BankSyncAlertEmailProps;

export default BankSyncAlertProviderPreview;
