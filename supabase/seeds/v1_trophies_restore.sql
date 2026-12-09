-- Restauration temporaire des 21 trophées v1 dans Supabase
-- - Met à jour les 11 trophées existants (titre, description, rareté, is_hidden, tags, is_implemented)
--   sans toucher à leurs colonnes v2 (category, is_theme_unlocker) ni aux autres trophées v2.
-- - Insère les 10 trophées v1 manquants avec category = 'legacy_v1' et is_theme_unlocker = false
--   pour pouvoir les supprimer facilement quand la refonte des thèmes/trophées v2 sera terminée.

-- 1) Insertion des 10 trophées v1 manquants (facilement identifiables via category = 'legacy_v1')
INSERT INTO achievements (id_name, title, description, rarity, is_hidden, tags, category, is_implemented, is_theme_unlocker)
VALUES
  ('insert_coin', 'Insert Coin', 'Ajoute ton tout premier jeu à la collection.', 'bronze', false, ARRAY['onboarding', 'ajout'], 'legacy_v1', true, false),
  ('identite_secrete', 'Identité Secrète', 'Modifie ton profil pour la première fois.', 'bronze', false, ARRAY['profil', 'personnalisation'], 'legacy_v1', true, false),
  ('etagere_virtuelle', 'Étagère virtuelle', 'Atteindre 10 jeux dans sa collection.', 'argent', false, ARRAY['collection', 'palier'], 'legacy_v1', true, false),
  ('boutique_independante', 'Boutique indépendante', 'Atteindre 50 jeux dans sa collection.', 'or', false, ARRAY['collection', 'palier'], 'legacy_v1', true, false),
  ('musee_jeu_video', 'Musée du jeu vidéo', 'Atteindre 100 jeux dans sa collection.', 'platine', false, ARRAY['collection', 'palier'], 'legacy_v1', true, false),
  ('generique_fin', 'Générique de fin', 'Passer le statut de 10 jeux à ''Terminé''.', 'argent', false, ARRAY['progression', 'termine'], 'legacy_v1', true, false),
  ('completionniste', 'Complétionniste', 'Passer le statut de 25 jeux à ''Terminé''.', 'or', false, ARRAY['progression', 'termine'], 'legacy_v1', true, false),
  ('backlog_sueur', 'Backlog en sueur', 'Avoir plus de 20 jeux en statut ''Prochainement''.', 'argent', false, ARRAY['progression', 'backlog'], 'legacy_v1', true, false),
  ('eclectique', 'Éclectique', 'Posséder des jeux issus de 7 genres différents.', 'argent', false, ARRAY['diversite', 'genre'], 'legacy_v1', true, false),
  ('archiviste', 'Archiviste', 'Remplir absolument tous les champs optionnels d''un jeu.', 'or', false, ARRAY['completion', 'metadonnees'], 'legacy_v1', true, false)
ON CONFLICT (id_name) DO UPDATE SET
  title = EXCLUDED.title,
  description = EXCLUDED.description,
  rarity = EXCLUDED.rarity,
  is_hidden = EXCLUDED.is_hidden,
  tags = EXCLUDED.tags,
  category = EXCLUDED.category,
  is_implemented = EXCLUDED.is_implemented,
  is_theme_unlocker = EXCLUDED.is_theme_unlocker;

-- 2) Restauration des 11 trophées v1 déjà présents en base (préserve id, category, is_theme_unlocker)
UPDATE achievements SET title = 'Critique d''art', description = 'Attribue une note et un commentaire à un jeu.', rarity = 'bronze', is_hidden = false, tags = ARRAY['onboarding', 'interaction'], is_implemented = true WHERE id_name = 'critique_art';
UPDATE achievements SET title = 'Coup de foudre', description = 'Ajoute un jeu à tes favoris.', rarity = 'bronze', is_hidden = false, tags = ARRAY['onboarding', 'favori'], is_implemented = true WHERE id_name = 'coup_de_foudre';
UPDATE achievements SET title = 'Mon précieux', description = 'Crée une catégorie personnalisée.', rarity = 'bronze', is_hidden = false, tags = ARRAY['organisation', 'categorie'], is_implemented = true WHERE id_name = 'mon_precieux';
UPDATE achievements SET title = 'Guerre des consoles', description = 'Posséder des jeux sur au moins 5 plateformes différentes.', rarity = 'argent', is_hidden = false, tags = ARRAY['diversite', 'plateforme'], is_implemented = true WHERE id_name = 'guerre_consoles';
UPDATE achievements SET title = 'Rétro-Gamer', description = 'Ajouter un jeu dont l''année de sortie est antérieure à l''an 2000.', rarity = 'or', is_hidden = false, tags = ARRAY['decouverte', 'retro'], is_implemented = true WHERE id_name = 'retro_gamer';
UPDATE achievements SET title = 'Data Analyst', description = 'Consulter la page des Statistiques Avancées.', rarity = 'argent', is_hidden = false, tags = ARRAY['fonctionnalite', 'statistiques'], is_implemented = true WHERE id_name = 'data_analyst';
UPDATE achievements SET title = 'Nostalgie', description = 'Regarder l''animation de démarrage en entier.', rarity = 'argent', is_hidden = false, tags = ARRAY['fonctionnalite', 'visuel'], is_implemented = true WHERE id_name = 'nostalgie';
UPDATE achievements SET title = 'It''s a me !', description = 'Ajouter un jeu contenant le mot ''Mario''.', rarity = 'or', is_hidden = true, tags = ARRAY['easter-egg', 'secret'], is_implemented = true WHERE id_name = 'its_a_me';
UPDATE achievements SET title = 'Rage Quit', description = 'Supprimer un jeu de sa collection.', rarity = 'bronze', is_hidden = true, tags = ARRAY['easter-egg', 'suppression'], is_implemented = true WHERE id_name = 'rage_quit';
UPDATE achievements SET title = 'Voyage dans le temps', description = 'Voir l''historique de 10 jeux d''affilée.', rarity = 'or', is_hidden = true, tags = ARRAY['easter-egg', 'navigation'], is_implemented = true WHERE id_name = 'voyage_temps';
UPDATE achievements SET title = 'Insomniaque', description = 'Ajouter ou modifier un jeu entre 2h et 5h du matin.', rarity = 'argent', is_hidden = true, tags = ARRAY['easter-egg', 'horaire'], is_implemented = true WHERE id_name = 'insomniaque';

-- ============================================================================
-- NETTOYAGE FUTUR (quand la refonte thèmes / trophées v2 sera terminée) :
-- DELETE FROM achievements WHERE category = 'legacy_v1';
-- ============================================================================
