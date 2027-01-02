CREATE TABLE objednavky (id INTEGER PRIMARY KEY, vytvorena TEXT NOT NULL, odeslana TEXT);
CREATE TABLE polozky (objednavka INTEGER NOT NULL REFERENCES objednavky(id), kod TEXT NOT NULL REFERENCES zbozi(kod), kusy INTEGER NOT NULL);
