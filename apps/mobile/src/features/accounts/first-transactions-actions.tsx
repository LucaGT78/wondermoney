import { useTranslation } from 'react-i18next'
import { StyleSheet, View } from 'react-native'

import { Button } from '@/components/ui/button'
import { themeTokens } from '@/theme/tokens'

/**
 * The two ways to put transactions in by hand, side by side in an empty transactions section
 * (web's `FirstTransactionsActions`): add one, the section's one primary action, or import a
 * statement, in outline. Each shows only when its handler is given: the import's caller passes
 * one only when the server takes statement files and the account can take a statement.
 */
export function FirstTransactionsActions({ onAdd, onImport, addLabel }: { onAdd?: () => void; onImport?: () => void; addLabel?: string }) {
  const { t } = useTranslation()
  if (!onAdd && !onImport) return null
  return (
    <View style={styles.row}>
      {onAdd ? <Button icon="plus" label={addLabel ?? t('accountsOverview.addTransaction')} onPress={onAdd} testID="first-transactions-add" /> : null}
      {onImport ? <Button icon="download" label={t('accountsOverview.importStatement')} onPress={onImport} testID="first-transactions-import" variant="outline" /> : null}
    </View>
  )
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: themeTokens.spacing[2] },
})
