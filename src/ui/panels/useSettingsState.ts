import { useSettings } from '../../state/store';

export function useSettingsState() {
  const s = useSettings((st) => st.settings);
  const update = useSettings((st) => st.update);
  return [s, update] as const;
}
