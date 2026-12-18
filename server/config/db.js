const mysql = require('mysql2/promise');
const { dbHost, dbPort } = require('./env');

// Create the connection pool (DAL Layer Pattern)
const pool = mysql.createPool({
    host: dbHost,
    port: dbPort,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'eserbisyo_db',
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 100,
    connectTimeout: 5000,
    timezone: '+08:00',
    multipleStatements: false
});
// DATETIME values and NOW() use Philippine time, irrespective of host timezone.
pool.pool.on('connection', connection => connection.query("SET SESSION time_zone = '+08:00'"));

module.exports = pool;
