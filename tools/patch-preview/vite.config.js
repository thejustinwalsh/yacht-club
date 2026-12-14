import { defineConfig } from 'vite';
import { vitexec } from 'vitexec';
export default defineConfig({plugins:[vitexec()],server:{fs:{allow:['../..']}}});
