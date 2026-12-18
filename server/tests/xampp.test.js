const test=require('node:test');
const assert=require('node:assert/strict');
const {isXamppBase}=require('../config/xampp');
test('only XAMPP mysql basedir is accepted on Windows',()=>{
    assert.equal(isXamppBase('C:/xampp/mysql/', 'C:\\xampp', 'win32'),true);
    assert.equal(isXamppBase('c:\\XAMPP\\MYSQL\\','C:\\xampp','win32'),true);
    assert.equal(isXamppBase('C:/Program Files/MariaDB/', 'C:\\xampp', 'win32'),false);
    assert.equal(isXamppBase('C:/xampp-other/mysql/', 'C:\\xampp', 'win32'),false);
});
