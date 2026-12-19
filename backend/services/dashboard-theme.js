export const dashboardThemes = Object.freeze(['default', 'winter', 'ramadan']);

export async function dashboardTheme(db) {
  const { rows } = await db.query('SELECT active_theme FROM platform_settings WHERE singleton');
  const value = rows[0]?.active_theme;
  return dashboardThemes.includes(value) ? value : 'default';
}
