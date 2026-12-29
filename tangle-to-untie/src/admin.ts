/** The admin panel (admin.html, AC-42): the theme switch, the styles and src/ui/admin.ts. */
import './lib/hw-theme.js';
import './styles.css';
import { mountAdmin } from './ui/admin';

const root = document.getElementById('admin');
if (!root) throw new Error('admin.html needs <div id="admin">');
mountAdmin(root);
