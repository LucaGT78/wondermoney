import { useRouter } from 'expo-router'
import { useTranslation } from 'react-i18next'
import { Alert } from 'react-native'

import { ApiError } from '@/lib/api/errors'
import { useUpdateUserPreferences, useUserPreferences } from '@/features/preferences/use-user-preferences'

import { CategoriesScreen, type CategoriesViewState } from './categories-screen'
import { mapCategories, visibleCategoryViews } from './categories-view-model'
import { useCategories } from './use-categories'
import { useCategoryWrite, useCategoryWriteDemoLocked, useCategoryWriteGate } from './use-category-write'

export function CategoriesRoute() {
  const query = useCategories()
  const preferences = useUserPreferences()
  const updatePreferences = useUpdateUserPreferences()
  const writeGate = useCategoryWriteGate()
  const demoLocked = useCategoryWriteDemoLocked()
  const write = useCategoryWrite()
  const router = useRouter()
  const { t, i18n } = useTranslation()
  let state: CategoriesViewState
  if (query.isAccessTransition) state = { status: 'access-transition' }
  else if (query.isLoading) state = { status: 'loading' }
  else if (query.data) state = { status: query.isRefreshFailure ? 'refresh-error' : 'loaded', categories: visibleCategoryViews(mapCategories(query.data, t, i18n.language), preferences.data?.hideSystemCategories === true), refreshing: query.isRefreshing }
  else if (query.error instanceof ApiError && query.error.code === 'invalid-response') state = { status: 'invalid-response' }
  else state = { status: 'error' }
  // A system category's switch sets "counts as spending" for this household only.
  const onToggleCountsAsSpending = (categoryId: number, countsAsSpending: boolean) => {
    write.mutate({ type: 'edit', categoryId, payload: { countsAsSpending } }, {
      onError: () => Alert.alert(t('categories.toggleFailedTitle'), t('categories.toggleFailedMessage')),
    })
  }
  return <CategoriesScreen state={state} createBlocked={writeGate !== null || demoLocked} demoLocked={demoLocked} togglePending={write.isPending} onToggleCountsAsSpending={onToggleCountsAsSpending} visibility={{ hidden: preferences.data?.hideSystemCategories === true, disabled: !preferences.data || updatePreferences.isPending, error: preferences.isError || updatePreferences.isError, onChange: (hidden) => updatePreferences.mutate({ hideSystemCategories: hidden }), onRetry: () => { if (updatePreferences.isError && updatePreferences.variables) updatePreferences.mutate(updatePreferences.variables); else void preferences.refetch() } }} onBack={() => { if (router.canGoBack()) router.back(); else router.replace('/more') }} onRetry={async () => { await query.refetch() }} onCreate={() => router.push('/settings/categories/create')} onEdit={(categoryId) => router.push({ pathname: '/settings/categories/[categoryId]/edit', params: { categoryId: String(categoryId) } })} />
}
