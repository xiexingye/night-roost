FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /app
COPY pom.xml .
COPY src src
COPY public public
COPY app app
COPY lib/catalog.json lib/catalog.json
COPY drizzle drizzle
RUN mvn -B -ntp package

FROM eclipse-temurin:21-jre-jammy
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends curl && rm -rf /var/lib/apt/lists/* \
    && install -d -m 700 -o 1000 -g 1000 /app/state/data
COPY --from=build /app/target/night-roost.jar /app/night-roost.jar
USER 1000:1000
ENV HOST=0.0.0.0 DATABASE_PATH=/app/state/data/night-roost.sqlite
EXPOSE 3000
ENTRYPOINT ["java", "-jar", "/app/night-roost.jar"]
