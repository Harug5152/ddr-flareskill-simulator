FROM nginx:alpine
COPY index.html bookmarklet.js config.example.js preview.js editor.js refresh.css favicon.png /usr/share/nginx/html/
