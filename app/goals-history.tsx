import { useLocalSearchParams } from 'expo-router';
import { HistoryPage } from '../src/features/dailyGoals/HistoryPage';

/** Which days and weeks the goals were reached, and their trends over time. */
export default function GoalsHistoryScreen() {
  const { period, view } = useLocalSearchParams<{ period?: string; view?: string }>();
  return <HistoryPage initialPeriod={period === 'week' ? 'week' : 'day'} initialView={view === 'trends' ? 'trends' : 'history'} />;
}
