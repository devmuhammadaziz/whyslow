FROM ubuntu:22.04
WORKDIR /app
COPY . .
RUN apt-get update && apt-get install -y curl
RUN npm install
CMD ["node", "index.js"]
