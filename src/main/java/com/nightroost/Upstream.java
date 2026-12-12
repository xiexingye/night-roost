package com.nightroost;

import com.fasterxml.jackson.databind.*;

import org.springframework.stereotype.Component;

import java.io.IOException;
import java.net.URI;
import java.net.http.*;
import java.time.Duration;
import java.util.concurrent.*;

@Component
class Upstream implements AutoCloseable {
    private final HttpClient http =
            HttpClient.newBuilder()
                    .connectTimeout(Duration.ofSeconds(4))
                    .followRedirects(HttpClient.Redirect.NEVER)
                    .build();
    private final ObjectMapper json;

    Upstream(ObjectMapper json) {
        this.json = json;
    }

    // Limit both chunked and fixed-length provider responses before accumulating them.
    private static class LimitedBody implements HttpResponse.BodySubscriber<byte[]> {
        private final HttpResponse.BodySubscriber<byte[]> delegate =
                HttpResponse.BodySubscribers.ofByteArray();
        private Flow.Subscription subscription;
        private long remaining = 4L * 1024 * 1024;

        public CompletionStage<byte[]> getBody() {
            return delegate.getBody();
        }

        public void onSubscribe(Flow.Subscription value) {
            subscription = value;
            delegate.onSubscribe(value);
        }

        public void onNext(java.util.List<java.nio.ByteBuffer> buffers) {
            for (var buffer : buffers) {
                remaining -= buffer.remaining();
                if (remaining < 0) {
                    subscription.cancel();
                    delegate.onError(new IOException("Upstream response too large"));
                    return;
                }
            }
            delegate.onNext(buffers);
        }

        public void onError(Throwable ex) {
            delegate.onError(ex);
        }

        public void onComplete() {
            delegate.onComplete();
        }
    }

    private HttpResponse<byte[]> send(HttpRequest.Builder request, long timeout)
            throws IOException {
        var future =
                http.sendAsync(
                        request.timeout(Duration.ofMillis(timeout)).build(),
                        response -> new LimitedBody());
        try {
            var result = future.get(timeout, TimeUnit.MILLISECONDS);
            if (result.statusCode() / 100 != 2)
                throw new IOException("Upstream did not return success");
            return result;
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new IOException(e);
        } catch (ExecutionException | TimeoutException e) {
            throw new IOException(e);
        } finally {
            future.cancel(true);
        }
    }

    JsonNode metadata(String url) throws IOException {
        var request = HttpRequest.newBuilder(URI.create(url)).header("Accept", "application/json");
        return json.readTree(send(request, 6500).body());
    }

    byte[] jpeg(String url) throws IOException {
        var response = send(HttpRequest.newBuilder(URI.create(url)), 5000);
        if (!response.headers().firstValue("Content-Type").orElse("").startsWith("image/jpeg"))
            throw new IOException("No JPEG");
        return response.body();
    }

    JsonNode chat(URI endpoint, String key, Object payload) throws IOException {
        var request =
                HttpRequest.newBuilder(endpoint)
                        .header("Content-Type", "application/json")
                        .header("Authorization", "Bearer " + key)
                        .POST(
                                HttpRequest.BodyPublishers.ofByteArray(
                                        json.writeValueAsBytes(payload)));
        return json.readTree(send(request, 6500).body());
    }

    @Override
    public void close() {
        http.shutdownNow();
    }
}
