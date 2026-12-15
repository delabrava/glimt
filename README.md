# Glimt

En snabb dashboard för hemmet i Home Assistants sidopanel. Den skalar från telefon
till väggplatta och dator. Glimt är ett **tillägg (add-on) med ingress**, samma upplägg
som [NibePilot](https://github.com/delabrava/nibepilot), och använder inte Lovelace.

<p>
  <img src="docs/tablet.png" width="360" alt="Väggplatta">
  <img src="docs/phone.png" width="190" alt="Mobil">
  <img src="docs/phone-room.png" width="190" alt="Rum">
  <img src="docs/phone-car.png" width="190" alt="Bil">
</p>

## Vad den visar

- **Överst:** hälsning, klocka och väder, plus etiketter för inne, elpris, antal hemma,
  soluppgång och valfria sensorer (till exempel post och sopkärl).
- **Ute:** temperatur med max och min sedan midnatt och en kurva för det senaste dygnet.
- **Rum:** alla rum från HA. Ett tryck öppnar temperatur, luftfuktighet, luftkvalitet och
  lampor med ljusstyrka.
- **Lampor:** Släck allt, Tänd allt och en lista över alla lampor.
- **Hus & bil:** värmepump, bil (klimat, lås och lås upp), el och sol, och elpris med
  billigaste tvåtimmarsperioden.
- **Elpris:** prisdiagram för i dag och i morgon, hämtat med Tibber-integrationens åtgärd
  `tibber.get_prices` (eller från en elpris-sensor med `raw_today`/`raw_tomorrow`, t.ex. Nordpool).
  Staplarna är färgade efter dygnets snitt. Tryck eller dra i diagrammet för att se ett pris.
  Slå på det under **Inställningar → Energi**.
- **Dagsbrief:** text från en sensor.

## Installera

1. **Inställningar → Tillägg → Tilläggsbutik → ⋮ → Arkiv**, lägg till `https://github.com/delabrava/glimt`.
2. Installera **Glimt**, starta och slå på **Visa i sidopanelen**.
3. Öppna Glimt och tryck på **Inställningar** längst ner. Där ser du hur rummen är indelade,
   och där väljer du väder, elpris, värmepump och bil.

### Rum

Glimt hämtar alla rum (områden) från Home Assistant. Under **Inställningar → Rum** trycker
du på ett rum och väljer:

- om rummet ska visas i Glimt,
- en givare för **temperatur**, en för **luftfuktighet** och en för **luftkvalitet**,
- valfritt antal **lampor** (även smarta kontakter, `switch.*`).

Sökrutan visar entiteter som ligger i rummet i HA först. Rum som inte har ställts in än får
ett förslag utifrån vad som ligger i rummet i HA. Inget ändras i Home Assistant.

Inställningarna sparas i tillägget och följer med i säkerhetskopior. Panelen syns för alla
användare (`panel_admin: false`), så även väggplattan kan använda den om den är inloggad
som en vanlig användare.

## Hur det är byggt

| Fil | Vad den gör |
| :-- | :-- |
| `glimt/config.yaml` | Beskriver tillägget för HA. Höj `version` för att HA ska erbjuda en uppdatering |
| `glimt/server.py` | Python, bara standardbiblioteket. Hämtar tillstånd, rum och historik från HA och skickar bara det som visas |
| `glimt/demo.py` | Ett påhittat hem för att prova utan HA |
| `glimt/www/` | Gränssnittet: ren HTML, CSS och JavaScript, inget ramverk och inget byggsteg |

Dashboarden får bara styra entiteter som finns i rummen eller som valts i inställningarna,
och bara med ett fåtal tillåtna tjänster (lampor, lås, portar, knappar).

Prova lokalt: `cd glimt && python3 server.py` och öppna http://localhost:8099 (demoläge).

Ikoner: [Material Design Icons](https://pictogrammers.com/library/mdi/) (Apache 2.0).
