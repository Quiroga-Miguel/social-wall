# Usamos una versión ligera de Node (Alpine Linux)
FROM node:18-alpine

# Creamos el directorio de trabajo dentro del contenedor
WORKDIR /usr/src/app

# Copiamos primero los archivos de dependencias (para aprovechar el caché de Docker)
COPY package*.json ./

# Instalamos las dependencias
RUN npm install

# Copiamos el resto del código
COPY . .

# Exponemos el puerto que usa tu app
EXPOSE 3000

# Comando para iniciar la aplicación
CMD ["npm", "start"]
