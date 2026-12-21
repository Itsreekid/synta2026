CREATE TABLE faculty_programs (
  code text PRIMARY KEY CHECK (code ~ '^[a-z0-9-]{1,64}$'),
  category text NOT NULL CHECK (btrim(category) <> ''),
  degree text NOT NULL CHECK (btrim(degree) <> ''),
  track text NOT NULL DEFAULT '',
  active boolean NOT NULL DEFAULT true,
  UNIQUE (degree, track)
);

-- Registration labels. A blank track covers the common core before specialization.
INSERT INTO faculty_programs (code, category, degree, track) VALUES
  ('ig', 'Informatique et systèmes', 'Licence appliquée en informatique de gestion', ''),
  ('info', 'Informatique et systèmes', 'Licence en Sciences de l’informatique', ''),
  ('info-1', 'Informatique et systèmes', 'Licence en Sciences de l’informatique', 'Génie logiciel'),
  ('info-2', 'Informatique et systèmes', 'Licence en Sciences de l’informatique', 'Science des données'),
  ('info-3', 'Informatique et systèmes', 'Licence en Sciences de l’informatique', 'Informatique et multimédia'),
  ('isi', 'Informatique et systèmes', 'Licence en Ingénierie des systèmes informatiques', ''),
  ('isi-1', 'Informatique et systèmes', 'Licence en Ingénierie des systèmes informatiques', 'Internet des objets (IoT)'),
  ('isi-2', 'Informatique et systèmes', 'Licence en Ingénierie des systèmes informatiques', 'Systèmes embarqués'),
  ('isi-3', 'Informatique et systèmes', 'Licence en Ingénierie des systèmes informatiques', 'Réseaux et services informatiques'),
  ('bc', 'Informatique et systèmes', 'Licence en Business Computing', ''),
  ('bc-1', 'Informatique et systèmes', 'Licence en Business Computing', 'Business Intelligence'),
  ('bc-2', 'Informatique et systèmes', 'Licence en Business Computing', 'E-Business'),
  ('bc-3', 'Informatique et systèmes', 'Licence en Business Computing', 'Business Information Systems'),
  ('emd', 'Marketing et commerce digital', 'Licence en e-Marketing et stratégies digitales', ''),
  ('cd', 'Marketing et commerce digital', 'Licence en Commerce digital', ''),
  ('math', 'Sciences et technologies', 'Licence en Mathématiques', ''),
  ('phy', 'Sciences et technologies', 'Licence en Physique', ''),
  ('chim', 'Sciences et technologies', 'Licence en Chimie', ''),
  ('eea', 'Sciences et technologies', 'Licence en Électronique, électrotechnique et automatique (EEA)', ''),
  ('gc', 'Sciences et technologies', 'Licence en Génie civil', ''),
  ('gm', 'Sciences et technologies', 'Licence en Génie mécanique', ''),
  ('ge', 'Sciences et technologies', 'Licence en Génie énergétique', ''),
  ('sg', 'Économie et gestion', 'Licence en Sciences de gestion', ''),
  ('sg-1', 'Économie et gestion', 'Licence en Sciences de gestion', 'Marketing'),
  ('sg-2', 'Économie et gestion', 'Licence en Sciences de gestion', 'Finance'),
  ('sg-3', 'Économie et gestion', 'Licence en Sciences de gestion', 'Comptabilité'),
  ('sg-4', 'Économie et gestion', 'Licence en Sciences de gestion', 'Management'),
  ('se', 'Économie et gestion', 'Licence en Sciences économiques', ''),
  ('se-1', 'Économie et gestion', 'Licence en Sciences économiques', 'Commerce et finance internationale'),
  ('se-2', 'Économie et gestion', 'Licence en Sciences économiques', 'Banque et assurance'),
  ('se-3', 'Économie et gestion', 'Licence en Sciences économiques', 'Économie des affaires'),
  ('se-4', 'Économie et gestion', 'Licence en Sciences économiques', 'Data Science for Economics and Finance');

ALTER TABLE users ADD COLUMN faculty_program_code text REFERENCES faculty_programs(code);
