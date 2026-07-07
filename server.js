const express = require('express');
const { Pool } = require('pg');

const app = express();
const express = require('express');
const { Pool } = require('pg');

const app = express();

// NEU: Der Server nimmt den Port von Render, oder 3000, wenn er auf dem Mac läuft
const port = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static('public'));

// NEU: Die Datenbank-Verbindung wird dynamisch
const db = new Pool({
  connectionString: process.env.DATABASE_URL || 'postgresql://localhost:5432/postgres',
  // Wenn das Spiel im echten Internet läuft, brauchen wir eine verschlüsselte SSL-Verbindung
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false
});

// Ab hier bleibt alles wie vorher...
async function datenbankEinrichten() {


async function datenbankEinrichten() {
  try {
    await db.query(`
      CREATE TABLE IF NOT EXISTS spieler (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100),
        position VARCHAR(50),
        preis INTEGER,
        punkte_schnitt DECIMAL(3,1),
        besitzer_id INTEGER DEFAULT NULL,
        aufgestellt BOOLEAN DEFAULT FALSE
      );
    `);

    // NEU: Spalte für den Transfermarkt-Status hinzufügen
    await db.query(`ALTER TABLE spieler ADD COLUMN IF NOT EXISTS auf_markt BOOLEAN DEFAULT FALSE;`);

    await db.query(`
      CREATE TABLE IF NOT EXISTS manager (
        id SERIAL PRIMARY KEY,
        name VARCHAR(100),
        budget INTEGER
      );
    `);

    await db.query(`
      CREATE TABLE IF NOT EXISTS gebote (
        id SERIAL PRIMARY KEY,
        spieler_id INTEGER UNIQUE,
        manager_id INTEGER,
        gebot_summe INTEGER
      );
    `);

    const checkManager = await db.query('SELECT COUNT(*) FROM manager');
    if (checkManager.rows[0].count === '0') {
      await db.query(`INSERT INTO manager (name, budget) VALUES ('Chef-Manager (Du)', 50000000), ('Gegner-Team', 50000000);`);
    }

    const checkSpieler = await db.query('SELECT COUNT(*) FROM spieler');
    if (parseInt(checkSpieler.rows[0].count) < 5) {
      await db.query('DELETE FROM spieler');
      await db.query(`
        INSERT INTO spieler (name, position, preis, punkte_schnitt, auf_markt) VALUES 
        ('Manuel Neuer', 'Torwart', 4500000, 4.2, false),
        ('Gregor Kobel', 'Torwart', 4000000, 4.5, false),
        ('Oliver Baumann', 'Torwart', 3000000, 3.9, false),
        ('Alejandro Grimaldo', 'Abwehr', 6500000, 6.2, false),
        ('Jeremie Frimpong', 'Abwehr', 5500000, 5.8, false),
        ('Nico Schlotterbeck', 'Abwehr', 4200000, 4.9, false),
        ('Jonathan Tah', 'Abwehr', 3800000, 5.1, false),
        ('Waldemar Anton', 'Abwehr', 3500000, 4.4, false),
        ('Florian Wirtz', 'Mittelfeld', 8500000, 7.8, false),
        ('Jamal Musiala', 'Mittelfeld', 8000000, 7.5, false),
        ('Xavi Simons', 'Mittelfeld', 7000000, 7.1, false),
        ('Granit Xhaka', 'Mittelfeld', 6000000, 6.5, false),
        ('Julian Brandt', 'Mittelfeld', 4800000, 5.4, false),
        ('Harry Kane', 'Sturm', 10000000, 8.2, false),
        ('Loïs Openda', 'Sturm', 7500000, 7.0, false),
        ('Serhou Guirassy', 'Sturm', 7000000, 7.3, false);
      `);
      
      // Beim allerersten Start direkt mal 5 zufällige Spieler auf den Markt werfen
      await db.query(`UPDATE spieler SET auf_markt = true WHERE id IN (SELECT id FROM spieler ORDER BY RANDOM() LIMIT 5);`);
      console.log("🔥 Datenbank-Upgrade erfolgreich! 16 Stars geladen, die ersten 5 sind auf dem Markt.");
    }
  } catch (fehler) {
    console.error("Fehler bei der Datenbank:", fehler);
  }
}

datenbankEinrichten();

// --- ROUTEN ---

app.get('/mein-konto', async (req, res) => {
  try {
    const ergebnis = await db.query('SELECT * FROM manager WHERE id = 1');
    res.json(ergebnis.rows[0]);
  } catch (fehler) {
    res.status(500).send("Fehler");
  }
});

app.get('/mein-kader', async (req, res) => {
  try {
    const ergebnis = await db.query(`SELECT * FROM spieler WHERE besitzer_id = 1 ORDER BY CASE position WHEN 'Torwart' THEN 1 WHEN 'Abwehr' THEN 2 WHEN 'Mittelfeld' THEN 3 WHEN 'Sturm' THEN 4 END, preis DESC`);
    const formatierteSpieler = ergebnis.rows.map(p => ({ id: p.id, name: p.name, position: p.position, preis: p.preis, punkteSchnitt: p.punkte_schnitt, aufgestellt: p.aufgestellt }));
    res.json(formatierteSpieler);
  } catch (fehler) {
    res.status(500).send("Datenbank-Fehler");
  }
});

app.post('/aufstellen', async (req, res) => {
  const { spielerId, aufgestellt } = req.body;
  try {
    if (aufgestellt) {
      const spielerRes = await db.query('SELECT position FROM spieler WHERE id = $1 AND besitzer_id = 1', [spielerId]);
      if (spielerRes.rows.length === 0) return res.status(400).json({ fehler: "Spieler gehört dir nicht!" });
      const pos = spielerRes.rows[0].position;
      const countRes = await db.query('SELECT COUNT(*) FROM spieler WHERE besitzer_id = 1 AND position = $1 AND aufgestellt = true', [pos]);
      const aktuelleAnzahl = parseInt(countRes.rows[0].count);
      let maxErlaubt = pos === 'Torwart' ? 1 : (pos === 'Abwehr' || pos === 'Mittelfeld' ? 4 : 2);
      if (aktuelleAnzahl >= maxErlaubt) return res.status(400).json({ fehler: `Maximale Anzahl für ${pos} (${maxErlaubt}) erreicht!` });
    }
    await db.query('UPDATE spieler SET aufgestellt = $1 WHERE id = $2 AND besitzer_id = 1', [aufgestellt, spielerId]);
    res.json({ erfolg: true });
  } catch (fehler) {
    res.status(500).json({ fehler: "Fehler" });
  }
});

// ANPASSUNG: Zeigt nur Spieler an, die frei sind UND bei denen "auf_markt = true" ist!
app.get('/spieler', async (req, res) => {
  try {
    const ergebnis = await db.query(`
      SELECT s.*, g.gebot_summe 
      FROM spieler s 
      LEFT JOIN gebote g ON s.id = g.spieler_id AND g.manager_id = 1 
      WHERE s.besitzer_id IS NULL AND s.auf_markt = true
      ORDER BY s.preis DESC
    `);
    const formatierteSpieler = ergebnis.rows.map(p => ({ id: p.id, name: p.name, position: p.position, preis: p.preis, punkteSchnitt: p.punkte_schnitt, meinGebot: p.gebot_summe }));
    res.json(formatierteSpieler);
  } catch (fehler) {
    res.status(500).send("Datenbank-Fehler");
  }
});

app.post('/bieten', async (req, res) => {
  const { spielerId, gebotSumme } = req.body;
  try {
    const managerCheck = await db.query('SELECT budget FROM manager WHERE id = 1');
    if (gebotSumme > managerCheck.rows[0].budget) return res.status(400).json({ fehler: "Nicht genug Kapital!" });
    const spielerCheck = await db.query('SELECT preis FROM spieler WHERE id = $1', [spielerId]);
    if (gebotSumme < spielerCheck.rows[0].preis) return res.status(400).json({ fehler: "Gebot zu niedrig!" });
    await db.query(`INSERT INTO gebote (spieler_id, manager_id, gebot_summe) VALUES ($1, 1, $2) ON CONFLICT (spieler_id) DO UPDATE SET gebot_summe = EXCLUDED.gebot_summe;`, [spielerId, gebotSumme]);
    res.json({ erfolg: true });
  } catch (fehler) {
    res.status(500).json({ fehler: "Fehler" });
  }
});

app.post('/auswerten', async (req, res) => {
  try {
    const gebote = await db.query(`SELECT g.spieler_id, g.manager_id as user_id, g.gebot_summe as user_bid, s.preis, s.name FROM gebote g JOIN spieler s ON g.spieler_id = s.id WHERE s.besitzer_id IS NULL`);
    let protokoll = [];
    for (let row of gebote.rows) {
      let computerBietetMit = Math.random() > 0.4;
      let computerGebot = computerBietetMit ? Math.floor(row.preis * (1 + Math.random() * 0.15)) : 0;
      let gewinnerId = row.user_bid >= computerGebot ? 1 : 2;
      let kaufPreis = gewinnerId === 1 ? row.user_bid : computerGebot;
      
      // Spieler bekommt einen Besitzer und geht vom Markt runter
      await db.query('UPDATE spieler SET besitzer_id = $1, auf_markt = false WHERE id = $2', [gewinnerId, row.spieler_id]);
      await db.query('UPDATE manager SET budget = budget - $1 WHERE id = $2', [kaufPreis, gewinnerId]);
      protokoll.push({ spieler: row.name, deinGebot: row.user_bid, gegnerGebot: computerGebot, gewinner: gewinnerId === 1 ? "Du" : "Gegner-Team" });
    }
    await db.query('DELETE FROM gebote');
    res.json({ erfolg: true, protokoll: protokoll });
  } catch (fehler) {
    res.status(500).json({ fehler: "Fehler" });
  }
});

// NEU: DIE TRANSFERMARKT-ROTATION
app.post('/rotieren', async (req, res) => {
  try {
    // 1. Alle Spieler, die aktuell auf dem Markt sind und KEINEN Besitzer haben, vom Markt nehmen
    await db.query('UPDATE spieler SET auf_markt = false WHERE besitzer_id IS NULL');

    // 2. 5 NEU zufällige Spieler auswählen, die noch keinen Besitzer haben, und auf den Markt werfen
    await db.query(`
      UPDATE spieler 
      SET auf_markt = true 
      WHERE id IN (
        SELECT id FROM spieler 
        WHERE besitzer_id IS NULL 
        ORDER BY RANDOM() 
        LIMIT 5
      );
    `);

    res.json({ erfolg: true });
  } catch (fehler) {
    console.error(fehler);
    res.status(500).json({ fehler: "Fehler beim Rotieren des Marktes" });
  }
});

app.get('/match', async (req, res) => {
  try {
    const alleEingekauftenSpieler = await db.query('SELECT * FROM spieler WHERE besitzer_id IS NOT NULL');
    const meinTeam = alleEingekauftenSpieler.rows.filter(p => p.besitzer_id === 1 && p.aufgestellt === true);
    const gegnerAlle = alleEingekauftenSpieler.rows.filter(p => p.besitzer_id === 2);
    let gegnerTeam = [];
    const limits = { "Torwart": 1, "Abwehr": 4, "Mittelfeld": 4, "Sturm": 2 };
    const sektoren = ["Torwart", "Abwehr", "Mittelfeld", "Sturm"];
    let meinErgebnis = 0; let gegnerErgebnis = 0; let spielProtokoll = [];

    sektoren.forEach(sektor => {
      const meineSektorSpieler = meinTeam.filter(p => p.position === sektor);
      const meinSchnitt = meineSektorSpieler.length > 0 ? meineSektorSpieler.reduce((sum, p) => sum + parseFloat(p.punkte_schnitt), 0) / meineSektorSpieler.length : 0;
      const gegnerSektorAlle = gegnerAlle.filter(p => p.position === sektor).sort((a, b) => parseFloat(b.punkte_schnitt) - parseFloat(a.punkte_schnitt));
      const gegnerSektorAufgestellt = gegnerSektorAlle.slice(0, limits[sektor]);
      const gegnerSchnitt = gegnerSektorAufgestellt.length > 0 ? gegnerSektorAufgestellt.reduce((sum, p) => sum + parseFloat(p.punkte_schnitt), 0) / gegnerSektorAufgestellt.length : 0;

      let sektorGewinner = "Unentschieden";
      if (meinSchnitt > gegnerSchnitt && meinSchnitt > 0) { meinErgebnis++; sektorGewinner = "Tor für dich!"; }
      else if (gegnerSchnitt > meinSchnitt && gegnerSchnitt > 0) { gegnerErgebnis++; sektorGewinner = "Tor für Gegner!"; }
      spielProtokoll.push({ sektor: sektor, meinSchnitt: meinSchnitt.toFixed(2), gegnerSchnitt: gegnerSchnitt.toFixed(2), gewinner: sektorGewinner });
    });
    res.json({ endstand: `${meinErgebnis} : ${gegnerErgebnis}`, details: spielProtokoll, kaderGroesseIch: meinTeam.length });
  } catch (fehler) { res.status(500).send("Match-Fehler"); }
});

app.listen(port, () => { console.log(`Der Server läuft! Klicke hier: http://localhost:${port}`); });