# Two stages: Node.js builds the site, the final image holds only nginx and the built files. Used by the local environment, not by Render.
FROM node:24-slim AS build
WORKDIR /site
# The libraries change rarely: this layer is built anew only when their list changes.
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM nginx:1.30-alpine
# At the start the image of nginx puts the settings below into the template; the names of the servers are asked from the network of the container.
ENV NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1
ENV ILP_SERVER_ADDRESS=http://server:8080
COPY nginx/site.conf.template /etc/nginx/templates/default.conf.template
# A folder of its own: the usual one holds pages of nginx, which would open instead of the application.
COPY --from=build /site/dist /usr/share/nginx/site
