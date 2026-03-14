const express = require('express');
const http = require('http');
const { Server } = require("socket.io");
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const fsPromises = require('fs').promises;
const mongoose = require('mongoose');
const cors = require('cors');
const sharp = require('sharp');
const heicConvert = require('heic-convert');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

const MONGO_URI = process.env.MONGO_URI || 'mongodb://mongo:27017/socialwall';
mongoose.connect(MONGO_URI)
  .then(() => console.log('✅ MongoDB Conectado (Motor SHARP Activo)'))
  .catch(err => console.error('❌ Error Mongo:', err));

const FotoSchema = new mongoose.Schema({
    url: String,
    mensaje: String,
    autor: String,
    evento: { type: String, required: true, index: true },
    fecha: { type: Date, default: Date.now },
    estado: { type: String, default: 'pendiente' }
});
const Foto = mongoose.model('Foto', FotoSchema);

const upload = multer({ dest: '/tmp/' });

// --- 1. SUBIR FOTO ---
app.post('/subir', upload.single('foto'), async (req, res) => {
    if (!req.file) return res.status(400).send('Falta imagen');

    const eventoId = req.body.evento || 'general';
    const nombreArchivo = `${Date.now()}.jpg`;
    const dirFinal = `./public/uploads/${eventoId}`;
    const rutaFinal = path.join(dirFinal, nombreArchivo);
    const urlFinal = `/uploads/${eventoId}/${nombreArchivo}`;

    try {
        if (!fs.existsSync(dirFinal)) fs.mkdirSync(dirFinal, { recursive: true });

        let inputBuffer = await fsPromises.readFile(req.file.path);
        
        const isHeic = inputBuffer.readUInt32BE(4) === 0x66747970 && inputBuffer.readUInt32BE(8) === 0x68656963;
        if (isHeic) {
            inputBuffer = await heicConvert({ buffer: inputBuffer, format: 'JPEG', quality: 1 });
        }

        await sharp(inputBuffer)
            .rotate()
            .resize({ width: 1600, withoutEnlargement: true })
            .jpeg({ quality: 80 })
            .toFile(rutaFinal);

        try { await fsPromises.unlink(req.file.path); } catch(e) {}

        const nuevaFoto = new Foto({ url: urlFinal, mensaje: req.body.mensaje || '', autor: req.body.autor || 'Anónimo', evento: eventoId });
        const fotoGuardada = await nuevaFoto.save();
        
        io.to(eventoId).emit('foto_pendiente', fotoGuardada);
        res.json({ status: 'ok', data: fotoGuardada });
    } catch (error) {
        if (req.file && req.file.path) { try { fs.unlinkSync(req.file.path); } catch(e) {} }
        res.status(500).json({ error: 'Error al procesar la imagen' });
    }
});

// --- 2. SUBIR FONDO ---
app.post('/api/fondo', upload.single('fondo'), async (req, res) => {
    if (!req.file) return res.status(400).send('Falta imagen');
    const eventoId = req.body.evento || 'general';
    const dirFinal = `./public/uploads/${eventoId}`;
    const rutaFinal = path.join(dirFinal, 'fondo.jpg'); 
    const urlFinal = `/uploads/${eventoId}/fondo.jpg?t=${Date.now()}`; 

    try {
        if (!fs.existsSync(dirFinal)) fs.mkdirSync(dirFinal, { recursive: true });
        await sharp(req.file.path).resize({ width: 1920, height: 1080, fit: 'cover' }).jpeg({ quality: 85 }).toFile(rutaFinal);
        try { await fsPromises.unlink(req.file.path); } catch(e) {}

        io.to(eventoId).emit('cambio_fondo', urlFinal);
        res.json({ status: 'ok', url: urlFinal });
    } catch (error) {
        if (req.file && req.file.path) { try { fs.unlinkSync(req.file.path); } catch(e) {} }
        res.status(500).json({ error: 'Error procesando fondo' });
    }
});

// --- 3. RUTAS DE LECTURA Y ESTADO ---
app.get('/api/fotos', async (req, res) => {
    const eventoId = req.query.evento || 'general';
    const fotos = await Foto.find({ estado: 'aprobado', evento: eventoId }).sort({ fecha: -1 }).limit(50);
    res.json(fotos);
});

app.get('/api/fotos/pendientes', async (req, res) => {
    const eventoId = req.query.evento || 'general';
    const fotos = await Foto.find({ estado: 'pendiente', evento: eventoId }).sort({ fecha: 1 });
    res.json(fotos);
});

app.put('/api/fotos/:id/estado', async (req, res) => {
    try {
        const { estado } = req.body;
        const foto = await Foto.findByIdAndUpdate(req.params.id, { estado }, { new: true });
        if (foto && estado === 'aprobado') { io.to(foto.evento).emit('nueva_foto', foto); }
        res.json({ status: 'ok', foto });
    } catch (error) {
        res.status(500).json({ error: 'Error actualizando estado' });
    }
});

// --- 4. LA NUEVA RUTA DESTRUYE FOTOS (ELIMINAR) ---
app.delete('/api/fotos/:id', async (req, res) => {
    try {
        const foto = await Foto.findById(req.params.id);
        if (foto) {
            // Buscamos el archivo físico en la Raspberry y lo borramos
            const rutaArchivo = path.join(__dirname, 'public', foto.url.split('?')[0]); 
            if (fs.existsSync(rutaArchivo)) {
                fs.unlinkSync(rutaArchivo);
            }
            // Borramos el registro de la base de datos
            await Foto.findByIdAndDelete(req.params.id);
        }
        res.json({ status: 'ok' });
    } catch (error) {
        console.error("Error eliminando foto:", error);
        res.status(500).json({ error: 'Error eliminando foto' });
    }
});

io.on('connection', (socket) => {
    socket.on('unirse_evento', (id) => socket.join(id));
});

server.listen(3000, () => console.log('🚀 Servidor Profesional activo en puerto 3000'));