import Database from 'better-sqlite3'
import * as schema from './schema'

// Create database and initialize tables
const sqlite = new Database('./library.db')

// Initialize all tables from schema
for (const [tableName, tableDef] of Object.entries(schema)) {
  if (tableName === 'constructor' || tableName === 'prototype') continue
  
  const columns: string[] = []
  
  for (const [colName, colDef] of Object.entries(tableDef)) {
    if (colName === 'constructor' || colName === 'prototype') continue
    
    // Determine column type
    let type: string
    if (colName.includes('id') && !colName.includes('userId') && !colName.includes('bookId') && !colName.includes('locationId') && !colName.includes('reservationId')) {
      type = 'INTEGER PRIMARY KEY AUTOINCREMENT'
    } else if (colName.includes('Id') && colName.endsWith('Id')) {
      type = 'INTEGER'
    } else if (colName === 'name' || colName === 'email' || colName === 'password' || colName === 'isbn' || colName === 'title' || colName === 'author' || colName === 'publisher' || colName === 'description' || colName === 'coverImage' || colName === 'status' || colName === 'phone' || colName === 'city' || colName === 'address' || colName === 'postalCode' || colName === 'reviewText') {
      type = 'TEXT'
    } else if (colName === 'rating' || colName === 'totalRatings' || colName === 'publicationYear') {
      type = 'INTEGER'
    } else if (colName === 'averageRating') {
      type = 'REAL'
    } else {
      type = 'INTEGER'
    }
    
    columns.push(`"${colName}" ${type}`)
  }
  
  const columnDef = columns.join(', ')
  sqlite.exec(`CREATE TABLE IF NOT EXISTS "${tableName}" (${columnDef})`)
  console.log(`Created table: ${tableName}`)
}

console.log('Database initialized successfully')

// Close the database
sqlite.close()
