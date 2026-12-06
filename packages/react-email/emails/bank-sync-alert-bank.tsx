import BankSyncAlertEmail, { type BankSyncAlertEmailProps } from "../src/templates/bank-sync-alert";

/** Syncs keep failing because the bank itself fails or times out: usually the bank's, a reconnect may help. */
function BankSyncAlertBankPreview(props: BankSyncAlertEmailProps) {
  return <BankSyncAlertEmail {...props} />;
}

BankSyncAlertBankPreview.PreviewProps = {
  language: "en",
  firstName: "Marta",
  kind: "sync_failing",
  reason: "bank-not-responding",
  bankName: "Example Bank",
  failingSinceDate: "3 November",
  reconnectUrl: "https://app.wonder.money/en/settings?tab=connections",
  settingsUrl: "https://app.wonder.money/en/settings?tab=notifications",
  unsubscribeUrl: "https://app.wonder.money/en/unsubscribe?token=EXAMPLE",
} satisfies BankSyncAlertEmailProps;

export default BankSyncAlertBankPreview;
