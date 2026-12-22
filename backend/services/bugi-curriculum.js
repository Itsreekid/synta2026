// Tunisian Ministry of Education, Aides pédagogiques d'informatique 2024–2025.
// Public mirror: https://najahdaoues.alwaysdata.net/documents.php?nomdocument=Programmes+Officiels
// PDF page numbers below include cover pages. Summaries, not exhaustive exam rules.
const common = "Tronc commun : création 3D, partage en ligne, objets programmables (ESP32, MicroPython ou Arduino), types simples et conditions simples."; // 313 pp. 2–4

const info = { // 319, algorithmique pp. 2–13 and STI pp. 15–31
    "2eme": "Décomposition en modules, variables, chaînes, tableaux 1D, conditions, boucles et Python. Robotique, HTML, formulaires et CSS.",
    "3eme": "Matrices, enregistrements, tris sélection et bulles, recherches séquentielle et dichotomique, arithmétique, approximation, Python et Qt. STI : objets connectés, réseaux, HTML, CSS, JavaScript, bases relationnelles et SQL simple sans jointures ni agrégats.",
    bac: "Révision matrices et enregistrements. Fichiers texte et typés, tris insertion et Shell, récursivité, arithmétique, optimisation et approximation (zéro, point fixe, aires), Python et Qt. STI : bases relationnelles, SQL avec jointures et agrégats, HTML, CSS, JavaScript, PHP et formulaires."
};
const science = { // 318 pp. 2–5, 6–9, 10–14
    "2eme": "Filière Sciences : types simples, chaînes, affectation, entrées et sorties, conditions, boucle Pour, Python et objets programmables.",
    "3eme": "Tableaux 1D, Selon, Tant que, Répéter, modules, arithmétique, tri à bulles, recherche séquentielle, Python et objets connectés.",
    bac: "Algorithmique modulaire, tableaux 1D, tris sélection et insertion, recherche dichotomique, Python et interface graphique simple avec Qt."
};
const economics = { // 317 pp. 2–4, 5–7, 8–11
    "2eme": "Économie et services : collecte par formulaire, collaboration, tableur, calculs, tri, filtres et graphiques.",
    "3eme": "Économie et gestion : site web assisté, collecte et import de données, tableur, tableaux croisés et graphiques.",
    bac: "Économie et gestion : bases relationnelles en mode assisté (Access), CSV et Excel, analyse de données avec pandas, DataFrame, filtrage, tri et graphiques."
};
const letters = { // 316 pp. 2–3, 4–6, 7–8
    "2eme": "Collaboration en ligne, gestion de projet, retouche d’images, son, vidéo et publication de médias.",
    "3eme": "Cloud, formulaires, tableur, formules, tri, filtres, graphiques et publication vidéo.",
    bac: "Formulaires conditionnels, tableur, fonctions, filtres et graphiques, traitement de texte et mise en forme de documents."
};
const tracks = { informatique: info, sciences: science, mathematiques: science, technique: science, economie: economics, lettres: letters };

export function bugiCurriculum({ level, branch } = {}) {
    // Licence and independent learners use other/other. No lycée restrictions.
    if (!level || level === "other") return "Open computing tutoring, including university topics and any programming language. No lycée scope or school-level redirects.";
    const topics = level === "1ere" ? common : tracks[branch]?.[level];
    if (typeof topics !== "string") return "School track uncertain. Ask for the current chapter before assuming a syllabus.";
    return `Tunisia, Ministère de l’Éducation, Aides pédagogiques 2024–2025. Selected scope for ${level} ${level === "1ere" ? "" : branch}: ${topics}
Use these anchors and prerequisites. Redirect clearly out-of-track tasks to a nearby in-scope example. For an unlisted topic ask for their class exercise before deciding. These notes do not establish current exam requirements.`;
}
