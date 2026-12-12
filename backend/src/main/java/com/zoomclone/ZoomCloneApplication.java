package com.zoomclone;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@SpringBootApplication
@EnableScheduling
public class ZoomCloneApplication {

    public static void main(String[] args) {
        SpringApplication.run(ZoomCloneApplication.class, args);
    }
}
