import * as XLSX from 'xlsx'

export type RosterCsvRow = {
  name: string
  team: string
  role: 'P' | 'D' | 'C' | 'A'
  price: number
}

const normalizeHeader = (value: string) =>
  value
    .replace(/^\uFEFF/, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')

const ROLE_CODES: Record<string, RosterCsvRow['role']> = {
  p: 'P',
  portiere: 'P',
  d: 'D',
  difensore: 'D',
  c: 'C',
  centrocampista: 'C',
  a: 'A',
  attaccante: 'A',
}

export function parseRosterCsv(contents: string): RosterCsvRow[] {
  const workbook = XLSX.read(contents, { type: 'string', FS: ';' })
  const sheetName = workbook.SheetNames[0]
  const sheet = sheetName ? workbook.Sheets[sheetName] : undefined

  if (!sheet) {
    throw new Error('Il CSV non contiene righe da importare.')
  }

  const records = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    defval: '',
    raw: false,
  })

  if (records.length === 0) {
    throw new Error('Il CSV non contiene giocatori.')
  }

  const headers = Object.keys(records[0])
  const findHeader = (...names: string[]) =>
    headers.find((header) => names.includes(normalizeHeader(header)))

  const roleHeader = findHeader('ruolo')
  const nameHeader = findHeader('nome', 'nomegiocatore')
  const teamHeader = findHeader('squadra', 'squadrareale')
  const priceHeader = findHeader('costodacquisto', 'costodacquistofm')

  if (!roleHeader || !nameHeader || !teamHeader || !priceHeader) {
    throw new Error(
      'Colonne richieste non trovate. Servono Ruolo, Nome, Squadra e Costo d’acquisto.'
    )
  }

  const importedRows: RosterCsvRow[] = []

  records.forEach((record, index) => {
    if (Object.values(record).every((value) => String(value).trim() === '')) {
      return
    }

    const name = String(record[nameHeader] ?? '').trim()
    const team = String(record[teamHeader] ?? '').trim()
    const rawRole = normalizeHeader(String(record[roleHeader] ?? ''))
    const role = ROLE_CODES[rawRole]
    const rawPrice = String(record[priceHeader] ?? '').trim()
    const price = Number(rawPrice.replace(/\s/g, '').replace(',', '.'))

    if (!name || !team || !role || !Number.isSafeInteger(price) || price < 0) {
      throw new Error(
        `Dati non validi alla riga ${index + 2}: controlla nome, squadra, ruolo e costo d’acquisto.`
      )
    }

    importedRows.push({ name, team, role, price })
  })

  if (importedRows.length === 0) {
    throw new Error('Il CSV non contiene giocatori validi.')
  }

  return importedRows
}
