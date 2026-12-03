# Automatic scene maps

Implemented November 25, 2026. Approved travel and scene changes now require an AI-authored layout. The controller publishes a staged page, checks party ownership, copies linked player tokens and their bars/vision, verifies walls and lighting, then switches the player page before releasing the narration. The active-scene registry supplies subsequent NPC movement with the new board.

Supported scope: the test campaign, one to six participants with one exclusively controlled, standard-size character token each, outside combat. Split pages and ambiguous ownership stop the transfer. Original pages and tokens remain intact. NPC markers are public; enemy markers remain on the GM layer. This prototype uses clear ambient illumination with dynamic-lighting walls; atmospheric night lighting and warm hearth glow remain separate work.

Consent is rechecked until activation commits. Activity during preparation prevents the switch; activity after commitment queues for the destination. Rest/time-skip proposals do not switch maps. Missing or expired artwork login pauses preparation. The local upload login currently needs refreshing after eight hours.

Publication and activation journals are in data/scene-transitions and data/map-publications. An uncertain write requires inspection, never a blind retry. The active-scene registry is written before the page switch: interruption between those writes can leave registry and live page different, so inspect both before resuming. A verified page switch followed by failed narration delivery likewise requires review.

Live validation: the previously approved departure from the Drowsy Lantern was caught up by publishing and activating its exterior, preserving Test Hero's character link and vision. The live scene reader verified the courtyard, stable mare, north road and hero position. Player-view appearance still needs user confirmation. Sixty-eight targeted tests passed across map generation, publication, transition ordering, consent, sessions and movement. Future AI-generated transitions and real multiplayer timing still need live testing.
