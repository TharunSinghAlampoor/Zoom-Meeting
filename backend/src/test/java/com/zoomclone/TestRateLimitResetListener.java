package com.zoomclone;

import com.zoomclone.security.RateLimitFilter;
import org.springframework.context.ApplicationContext;
import org.springframework.test.context.TestContext;
import org.springframework.test.context.support.AbstractTestExecutionListener;

public class TestRateLimitResetListener extends AbstractTestExecutionListener {

    @Override
    public void afterTestClass(TestContext testContext) {
        if (testContext.hasApplicationContext()) {
            ApplicationContext ctx = testContext.getApplicationContext();
            if (ctx.containsBean("rateLimitFilter")) {
                ctx.getBean(RateLimitFilter.class).clearBuckets();
            }
        }
    }
}
