const test=require('node:test');
const assert=require('node:assert/strict');
const {databaseIdentifier,ensureDatabase}=require('../scripts/ensure-db');
const missing=()=>Object.assign(new Error('Missing schema'),{code:'ER_BAD_DB_ERROR'});
test('database setup rejects unsafe identifiers and system databases',()=>{
 assert.equal(databaseIdentifier('eserbisyo_db'),'\x60eserbisyo_db\x60');
 for(const name of ['','mysql','MYSQL','sys','my-db','test; DROP DATABASE mysql','a'.repeat(65)])assert.throws(()=>databaseIdentifier(name));
});
test('existing database is retained and check-only never creates a missing schema',async()=>{
 let statements=[];const good={query:async sql=>{statements.push(sql);}};
 assert.equal(await ensureDatabase(good,'eserbisyo_db',{verify:async()=>{}}),false);
 assert.deepEqual(statements,['USE \x60eserbisyo_db\x60']);
 statements=[];const absent={query:async sql=>{statements.push(sql);throw missing();}};
 await assert.rejects(()=>ensureDatabase(absent,'eserbisyo_db',{check:true,verify:async()=>{}}),{code:'ER_BAD_DB_ERROR'});
 assert.equal(statements.length,1);
});
test('fresh database creation is additive, verifies XAMPP first, and does not overwrite any record',async()=>{
 const statements=[];let exists=false;
 const connection={query:async sql=>{statements.push(sql);if(sql.startsWith('USE')&&!exists)throw missing();if(sql.startsWith('CREATE DATABASE IF NOT EXISTS'))exists=true;}};
 assert.equal(await ensureDatabase(connection,'eserbisyo_db',{verify:async()=>statements.push('VERIFIED XAMPP')}),true);
 assert.deepEqual(statements,['VERIFIED XAMPP','USE \x60eserbisyo_db\x60','CREATE DATABASE IF NOT EXISTS \x60eserbisyo_db\x60 CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci','USE \x60eserbisyo_db\x60']);
 statements.length=0;
 await assert.rejects(()=>ensureDatabase(connection,'eserbisyo_db',{verify:async()=>{throw Error('Wrong database server');}}),/Wrong database server/);
 assert.equal(statements.length,0);
});
