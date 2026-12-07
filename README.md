# Pflanzen

Gießplan und Pflegetagebuch für Zimmerpflanzen, als Web-App fürs iPhone.

## Was die App kann (Phase 1)

- Pflanzenarten anlegen, mit Gießabstand für Sommer (April bis September) und Winter (Oktober bis März), Dünge- und Umtopfmonaten, Licht, Erde und Hinweisen
- Pflanzen anlegen, mit Art, Standort, Foto und optional eigenen Gießabständen
- Gießen per Tipp auf den Wasserstand eintragen, oder mit Datum, Foto und Notiz
- Startseite mit „Heute gießen“, „In den nächsten Tagen“ und „Später“
- Verlauf pro Pflanze mit allen Fotos

Alle Daten und Fotos bleiben auf dem Gerät. Es gibt keinen Server und keine laufenden Kosten.

## Aufs iPhone holen

1. Die Adresse der App in **Safari** öffnen: https://schollini.github.io/pflanzen-app/
2. Unten auf **Teilen** tippen, dann **Zum Home-Bildschirm**.
3. Die App ab jetzt über das Icon auf dem Home-Bildschirm öffnen.

Wichtig: Die Daten gehören zu der App auf dem Home-Bildschirm. Was du im normalen Safari-Tab einträgst, siehst du dort nicht.

## Technik

- Reines HTML, CSS und JavaScript, ohne Build-Schritt
- Speicher: IndexedDB im Browser
- Offline-Nutzung über einen Service Worker
- Schrift: Bricolage Grotesque (SIL Open Font License, siehe `fonts/OFL.txt`)

## Geplante Phasen

1. Grundversion ✓
2. Kalender-Erinnerungen und Datensicherung
3. Push-Benachrichtigungen
4. KI-Foto-Check
5. Pflegekalender: Düngen, Umtopfen, Ableger
6. Feinschliff
