FROM mcr.microsoft.com/dotnet/sdk:10.0 AS backend-build
WORKDIR /src

COPY Backend/src/TripFlow.Backend.csproj Backend/src/
COPY data/destinations.json data/
RUN dotnet restore Backend/src/TripFlow.Backend.csproj

COPY Backend/src/*.cs Backend/src/
COPY Backend/src/Migrations/*.cs Backend/src/Migrations/
RUN dotnet publish Backend/src/TripFlow.Backend.csproj -c Release --no-restore -o /out -p:UseAppHost=false

FROM mcr.microsoft.com/dotnet/aspnet:10.0 AS backend-runtime
WORKDIR /app
COPY --from=backend-build /out/ ./
USER $APP_UID
ENV ASPNETCORE_HTTP_PORTS=8080
EXPOSE 8080
ENTRYPOINT ["dotnet", "TripFlow.Backend.dll"]

FROM node:24-bookworm-slim AS frontend-build
WORKDIR /src/Frontend
COPY Frontend/package.json Frontend/package-lock.json ./
RUN npm ci
COPY Frontend/index.html Frontend/tsconfig.json Frontend/vite.config.ts ./
COPY Frontend/src/ src/
COPY data/destinations.json /src/data/destinations.json
RUN npm run build

FROM backend-runtime AS site
COPY --from=frontend-build /src/Frontend/dist/ wwwroot/
