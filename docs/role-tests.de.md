# Berechtigungstests der Shop-Aktionen

[English](role-tests.md) · **Deutsch**

Geprüft am 7. Dezember 2026 mit temporären Datenbanken, echten Shop-Handlern und getrennten Testsitzungen für Gast, Kunde und ein Konto mit Admin-Flag. Ein weiteres Kundenkonto diente zur Prüfung der Eigentumsrechte. Die Tests vergleichen alle veröffentlichten Aktionen mit einer eigenen Liste der erwarteten Rechte. Neue Aktionen ohne festgelegte Testerwartung lassen den Testlauf fehlschlagen.

## Nativer C++-Shop

Alle **46 registrierten Aktionen** wurden über den Storefront-Endpunkt, die versionierte HTTPS-API und MCP aufgerufen. Die Tabelle zeigt die Ergebnisse **je Zugangsweg**. Insgesamt entsprachen **414 von 414** Ergebnissen der Erwartung.

| Sitzung | Erfolgreich ausgeführt | Wegen Rolle verweigert | Anmeldezustand oder Passkey-Nachweis erforderlich |
| --- | ---: | ---: | ---: |
| Gast | 13 | 30 | 3 |
| Kunde | 26 | 15 | 5 |
| Administrator | 41 | 0 | 5 |

Der Katalog umfasst 16 öffentlich erreichbare Aktionen, 14 Kundenaktionen, 15 Adminaktionen und eine Aufgabenabfrage für Eigentümer oder Administrator. Öffentlich erreichbare Anmeldeschritte können einen gültigen Passkey-Nachweis verlangen. Solche Ablehnungen weist die letzte Spalte aus. Ein fremdes Kundenkonto erhielt über alle drei Wege keinen Zugriff auf Bestellungen, Zahlungsstatus, Rechnungen, Rechnungsversand oder Aufnahmen eines anderen Kunden. Registrierung und Bestätigung per Passkey durchliefen separate Browsertests mit virtuellem Authentifikator. [Alle nativen Aktionen mit erwarteten Rollen](../native/test_role_matrix.py)

## Gehosteter Worker

Alle **18 Shop-Aktionen** wurden als HTTP-Aufruf und über den WebSocket-Handler ausgeführt. **108 von 108** Rollenentscheidungen entsprachen der Erwartung. Hinzu kamen fünf HTTP-Aliasse für Adminaktionen, Upload und Katalogdownload, vier geschützte Seiten, die Passkey-Endpunkte sowie die beiden lesenden Inspektor-Werkzeuge über REST und MCP.

| Sitzung | Je Zugangsweg erlaubt | Je Zugangsweg verweigert |
| --- | ---: | ---: |
| Gast | 3 | 15 |
| Kunde | 7 | 11 |
| Administrator | 18 | 0 |

Gäste konnten den Warenkorb füllen und einen Preis berechnen lassen. Für persönliches Guthaben und die Bestellung war eine Anmeldung nötig. Liefer- und Rechnungsadressen sowie Belege waren über die Kundenansicht nur für den jeweiligen Eigentümer sichtbar. Der Entzug des Admin-Flags wirkte auch auf einer offenen WebSocket-Verbindung. Das wiederholte Absenden einer Bestellung über 34 EUR erzeugte einen Beleg und ließ 66 EUR von 100 EUR Guthaben übrig. [Worker-Rollenprüfung](../tests/role-matrix.test.mjs) · [Checkout im Browser](../tests/browser_hosted_checkout.py) · [Passkeys im Browser](../tests/browser_hosted_keys.py)

## Nachprüfen

Im Projektverzeichnis startet `make -j2 test` die nativen Tests. Für den Worker laufen `npm ci && npm test`. Der CI-Workflow enthält die Chromium-Tests über HTTPS mit virtuellen Authentifikatoren und einen gesonderten Test der Linux-Dateisandbox. Die Rollenprüfung nutzte Testbestellungen und lokale Mailaufträge. Es wurde weder Geld abgebucht noch eine E-Mail zugestellt. [CI-Workflow](../.github/workflows/test.yml)
