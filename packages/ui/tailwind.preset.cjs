/** Shared by both apps' tailwind.config.js. The variables are set in src/theme/theme.css. */
const color = (name) => `rgb(var(--color-${name}) / <alpha-value>)`;

module.exports = {
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        background: color('background'),
        surface: color('surface'),
        border: color('border'),
        foreground: color('foreground'),
        muted: color('muted'),
        primary: color('primary'),
        onPrimary: color('on-primary'),
        accentGoals: color('accent-goals'),
        accentCalendar: color('accent-calendar'),
        accentTasks: color('accent-tasks'),
        accentMoney: color('accent-money'),
        accentLibrary: color('accent-library'),
        accentHealth: color('accent-health'),
        accentTimeTable: color('accent-time-table'),
        accentMindMaps: color('accent-mind-maps'),
        accentNews: color('accent-news'),
        accentEntertainment: color('accent-entertainment'),
        accentEarning: color('accent-earning'),
        accentJobs: color('accent-jobs'),
        accentFiles: color('accent-files'),
        accentInbox: color('accent-inbox'),
        accentHabits: color('accent-habits'),
        accentNotes: color('accent-notes'),
        accentPeople: color('accent-people'),
        accentReview: color('accent-review'),
      },
    },
  },
};
