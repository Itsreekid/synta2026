CREATE TABLE platform_settings (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  winter_theme_enabled boolean NOT NULL DEFAULT false
);
INSERT INTO platform_settings DEFAULT VALUES;
