package com.nightroost;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

@SpringBootApplication
public class NightRoost {
    public static void main(String[] args) throws Exception {
        if (args.length > 0 && ("backup".equals(args[0]) || "import-mysql".equals(args[0]))) {
            DataTools.run(args);
            return;
        }
        SpringApplication.run(NightRoost.class, args);
    }
}
