// Liste des 21 identifiants (id_name) de trophées actifs récupérés depuis Supabase.
// Les autres trophées présents dans Supabase restent en base mais ne sont pas encore affichés.
export const ACTIVE_TROPHY_IDS = [
  // Onboarding
  'insert_coin',
  'critique_art',
  'coup_de_foudre',
  'identite_secrete',
  'mon_precieux',

  // Collectionneur
  'etagere_virtuelle',
  'boutique_independante',
  'musee_jeu_video',
  'generique_fin',
  'completionniste',
  'backlog_sueur',

  // Explorateur
  'guerre_consoles',
  'eclectique',
  'retro_gamer',
  'archiviste',

  // Features V2
  'data_analyst',
  'nostalgie',

  // Easter Eggs (cachés)
  'its_a_me',
  'rage_quit',
  'voyage_temps',
  'insomniaque',
] as const

const ACTIVE_TROPHY_ID_SET = new Set<string>(ACTIVE_TROPHY_IDS)

export const isActiveTrophy = (idName?: string | null): boolean =>
  Boolean(idName && ACTIVE_TROPHY_ID_SET.has(idName))
