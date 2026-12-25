export { App } from './App';

// Reusable pieces with zero platform coupling — pulled in directly by
// apps/mobile (which builds its own screens rather than reusing desktop's,
// but shares these building blocks). See structure.md's Mobile section.
export { ThemeProvider } from './theme/ThemeProvider';
export { ThemePicker } from './theme/ThemePicker';
export { arrangeSections, sectionMeta, SECTIONS } from './sections';
export { useRemembered } from './lib/useRemembered';
export { searchEntries, useSearchEntries } from './components/quick/useSearchEntries';
export { CardBoard, type BoardCard } from './components/dashboard/CardBoard';
export { TodayPanel } from './components/dashboard/TodayPanel';
export { useSavingsChart, useSpendingChart, useTasksChart, useTrendsCard, useWeightChart } from './components/ui/Charts';
export { Welcome } from './components/feedback/Welcome';
export { SampleDataCard } from './components/settings/SampleDataCard';
export { ThemeToggle } from './theme/ThemeToggle';
export { TimeTableClock } from './components/timetable/ClockView';
export { LiveRotatingClock } from './components/timetable/LiveRotatingClock';
export { renderPdfCoverFromBase64, base64ToBytes } from './lib/pdfCover';
export { Card, CardHeader, CardTitle, CardContent } from './components/ui/Card';
export { Badge } from './components/ui/Badge';
export { Button } from './components/ui/Button';
export { EmptyState } from './components/ui/EmptyState';
export { ProgressBar } from './components/ui/ProgressBar';
export { Dialog, closeTopDialog } from './components/ui/Dialog';
export { Label, Input, Textarea, Select, Field } from './components/ui/FormControls';
export { Switch } from './components/ui/Switch';
export { AppFeedback } from './components/feedback/AppFeedback';
export { ErrorBoundary } from './components/feedback/ErrorBoundary';
export { SyncBadge } from './components/feedback/SyncBadge';
export { DriveSyncCard } from './components/settings/DriveSyncCard';
export { BackupCard } from './components/settings/BackupCard';
export { TrashCard } from './components/settings/TrashCard';
export { EventDialog } from './components/calendar/EventDialog';
export { EVENT_COLORS, eventColor } from './components/calendar/eventColors';
export { DueText } from './components/ui/DueText';
export { AiRetry } from './components/ui/AiRetry';
export { EntryDialog } from './components/money/EntryDialog';
export { AppointmentDialog, ExerciseDialog, FoodDialog, MetricDialog } from './components/health/HealthDialogs';
export { PageNumberDial } from './components/ui/PageNumberDial';
export { QuoteText } from './components/ui/QuoteText';
export { renderQuoteMarkdown } from './lib/quoteMarkdown';
export { MindMapEditor } from './components/mindmap/MindMapEditor';
export { MindMapPreview } from './components/mindmap/MindMapPreview';
export { useMindMapAutosave, type MindMapSaveStatus } from './components/mindmap/useMindMapAutosave';
