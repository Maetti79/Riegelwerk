# Nativer WebAssembler-Server

Ein Linux-Prozess bedient HTTP und WebSocket, interpretiert die WA-Anwendung und führt fällige Hintergrundjobs aus. C++20, Boost.Beast, SQLite, libcurl, libxml2 und libarchive bilden die Laufzeit. JavaScript im Browser aktualisiert die Beispielseite nach Preisänderungen. Zum Bauen und Starten des Servers genügen der C++-Compiler und die unten aufgeführten Systempakete.

## Bauen und ausführen

Auf Debian 13 oder Ubuntu 24.04:

```sh
sudo apt-get install g++ make pkg-config libboost-dev nlohmann-json3-dev libsqlite3-dev libarchive-dev libcurl4-openssl-dev libxml2-dev imagemagick curl wget python3
make -j2
make test
./build/wa serve examples/catalog/app.json --host 127.0.0.1 --port 8080 --data .wa-data
```

Öffne `http://127.0.0.1:8080/de` oder `/en`. HTML, Produktfotos, CSS, JSON und die Verbindung unter `/live` kommen direkt aus dem C++-Prozess. Der Katalog stammt beim ersten Start aus `shop/catalog.json`. Preise und Jobs liegen in SQLite. Der Dateispeicher liegt unterhalb des mit `--data` angegebenen Ordners. Der Prozess verwendet HTTP/1.1. Öffentliches HTTPS erfordert einen terminierenden Reverse Proxy. Der native Server ist derzeit für bis zu 32 gleichzeitige Verbindungen pro Prozess ausgelegt.

Die Preisregel aus dem bisherigen Shop ist unverändert ausführbar:

```sh
./build/wa check shop/shop.wa
./build/wa run shop/shop.wa CartPrice.total '[[{"price":3400,"qty":2}]]'
curl -s http://127.0.0.1:8080/api/action -H 'Content-Type: application/json' --data '{"name":"quote","input":{"id":"ripple","qty":2}}'
```

Die CLI liefert `6800`, die HTTP-Antwort `{"result":6800}`. Preise werden aus dem Katalog gelesen. Eine Aktion darf für den Browser nur einen registrierten Namen und Eingabedaten entgegennehmen.

## Eine Anwendung schreiben

Das Manifest registriert Quelldateien, Routen, Aktionen, Jobhandler, zugängliche Datensammlungen und öffentliche Asset-Verzeichnisse. Eine Route zeigt auf eine WA-Methode mit einem Requestparameter. Dieser enthält `method`, `path`, `query` und den als JSON gelesenen `body`. Ein abschließender Routenparameter wie `/exports/:id` steht unter `request.params.id`. Eine Aktion erhält `input`. Eine Jobmethode erhält `payload` und `context`. Verzeichnis- und Quellpfade im Manifest beziehen sich auf dessen Verzeichnis. Kopierbare Beispiele stehen in [app.json](../examples/catalog/app.json) und [catalog.wa](../examples/catalog/catalog.wa).

```text
class Hello
  method page(request)
    http.setHeader("Content-Language", "de")
    return http.html("<h1>Hallo aus WA</h1>")
  end
end
```

Für diese Datei genügt ein Manifest mit `{"sources":["hello.wa"],"routes":{"GET /":"Hello.page"}}`.

| Bereich | Native Operationen |
| --- | --- |
| HTTP und Live | `http.html`, `http.setHeader`, `http.setStatus`, `http.fail`, `live.emit` |
| Darstellung und Daten | `view.read`, `html.escape`, `text.replace`, `money.euro`, `num.inRange`, `list.append`, `data.get`, `data.set`, `data.pair` |
| SQLite | `db.read`, `db.list`, `db.save`, `db.remove` für registrierte Collections |
| Dateiübertragung | `upload.save()` verarbeitet einen rohen Bild-Body oder das Multipart-Feld `file`. `http.file(path, type)` sendet eine Datei nach der Rollenprüfung in WA. |
| Dateien und Medien | `file.read` und `file.write` für Text, `file.list`, `file.size`, `file.remove`, `image.resize` für PNG/JPEG/WebP nach PNG und `zip.create` |
| Integration | `api.get`, `api.post`, `api.request`, `api.download`, `json.parse`, `json.stringify`, `soap.call` für SOAP 1.1/1.2 |
| Prozesse | `shell.run` für ein festes Profil, `shell.curl`, `shell.wget` für registrierte Dienste |
| Hintergrundjobs | `job.enqueue(name, payload, delaySeconds, key)`, `job.status(id)` |
| Berechtigung | `auth.admin()` prüft die für diesen Request bestätigte Administratorrolle |

Im nativen Manifest stehen HTTP-Dienste unter `services` und feste Programme unter `shellProfiles`. Die Konfigurationsobjekte entsprechen `WA_SERVICES` und `WA_SHELL_PROFILES` in der [Befehlsreferenz](extensions.md). Zugangsdaten gehören ausschließlich in eine private Serverkonfiguration. Weder das Manifest noch `.wa`-Dateien werden als öffentliche Assets ausgeliefert, sofern das öffentliche Verzeichnis wie im Beispiel getrennt gewählt wird. Die SQLite-Queue hat drei Versuche, einen optionalen Deduplizierungsschlüssel und nimmt nach einem Neustart offene Jobs wieder auf. Lange oder wiederholte externe Seiteneffekte benötigen einen Idempotenzschlüssel beim Anbieter.

## Administration und Live-Verhalten

Native Verwaltungsaktionen benötigen ein vom Betreiber gesetztes `WA_ADMIN_TOKEN` mit mindestens 32 Zeichen und den passenden Bearer-Token des Clients. Das Beispiel prüft die Rolle vor Preisänderungen, Exporten und Jobstatus. Ein Preisupdate speichert die Änderung und sendet an alle verbundenen Tabs eine Aktualisierung. Eine neue Verbindung lädt den aktuellen Katalog erneut. Der Broadcast umfasst die Verbindungen desselben Prozesses. Die Datenbank bewahrt den Zustand bei Neustarts.

Der native Katalog zeigt Rendering, Übersetzung, Preisberechnung, Live-Änderungen und den Export an einem echten Ablauf. Registrierung, Warenkorb, transaktionaler Checkout und Layout-Editor des vollständigen Formwerk-Shops laufen weiterhin im Worker-Adapter. Die native Datenbank hat ihr eigenes Schema. Der C++-Server benötigt für den Produktivbetrieb ein natives Hostingziel.
