export async function winterThemeEnabled(db) {
  const { rows } = await db.query('SELECT winter_theme_enabled FROM platform_settings WHERE singleton');
  return rows[0]?.winter_theme_enabled === true;
}
