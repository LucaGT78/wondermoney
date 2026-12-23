import useUserPreferences from "./useUserPreferences";

export default function useHideSystemCategories() {
  return useUserPreferences().data?.hideSystemCategories === true;
}
