# Pflanzen

Gießplan und Pflegetagebuch für Zimmerpflanzen, als Web-App fürs iPhone.

## Was die App kann

**Pflanze per Foto hinzufügen (Phase 2):** Foto machen, ein paar Fragen zum Standort beantworten, und die KI (Google Gemini) erkennt die Art, erstellt ein komplettes Pflegeprofil mit an den Standort angepassten Gießabständen und macht einen Gesundheitscheck. Den kostenlosen Schlüssel trägst du unter „Einstellungen“ ein. Er bleibt auf dem Gerät.

**Pflege eintragen:** Gießen, Düngen, Umtopfen und Schädlingsbehandlung mit Foto und Notiz. Auf Wunsch wertet die KI den Eintrag aus und schlägt neue Gießabstände, eine Düngepause und einen Nachsorgeplan vor.

**Grundfunktionen (Phase 1):**

- Pflanzenarten anlegen, mit Gießabstand für Sommer (April bis September) und Winter (Oktober bis März), Dünge- und Umtopfmonaten, Licht, Erde und Hinweisen
- Pflanzen anlegen, mit Art, Standort, Foto und optional eigenen Gießabständen
- Gießen per Tipp auf den Wasserstand eintragen, oder mit Datum, Foto und Notiz
- Startseite mit „Heute gießen“, „In den nächsten Tagen“ und „Später“
- Verlauf pro Pflanze mit allen Fotos

Alle Daten und Fotos bleiben auf dem Gerät. Nur bei der Analyse wird das eine Foto an Google Gemini geschickt. Es gibt keinen eigenen Server und keine laufenden Kosten.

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
2. KI-Erkennung mit Pflegeprofil und Gesundheitscheck ✓
3. Kalender-Erinnerungen und Datensicherung
4. Push-Benachrichtigungen
5. Pflegekalender: Düngen, Umtopfen, Ableger, KI-Check bei jedem Gieß-Foto
6. Feinschliff
