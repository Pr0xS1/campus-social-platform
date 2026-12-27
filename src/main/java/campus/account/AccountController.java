package campus.account;

import campus.account.AccountDto.*;
import campus.common.Api;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.web.bind.annotation.*;
import static campus.common.Api.ok;

@RestController
@RequestMapping("/api")
class AccountController {
    private final AccountService accounts;
    AccountController(AccountService accounts) { this.accounts = accounts; }

    @GetMapping("/auth/me")
    Api<?> me() { return ok(accounts.me()); }

    @PostMapping("/auth/register")
    Api<?> register(@RequestBody Input data, HttpServletResponse response) {
        return signed(accounts.register(data), response);
    }

    @PostMapping("/auth/login")
    Api<?> login(@RequestBody Input data, HttpServletResponse response) {
        return signed(accounts.login(data), response);
    }

    private Api<?> signed(AccountService.Login result, HttpServletResponse response) {
        response.setHeader("Set-Cookie", result.cookie().toString());
        return ok(result.user());
    }

    @PostMapping("/auth/logout")
    Api<?> logout(HttpServletResponse response) {
        response.setHeader("Set-Cookie", accounts.logout().toString());
        return ok(null);
    }

    @PostMapping("/auth/password-reset")
    Api<?> reset(@RequestBody Input data) {
        accounts.reset(data);
        return ok(null);
    }

    @PatchMapping("/users/me")
    Api<?> edit(@RequestBody Input data) { return ok(accounts.edit(data)); }

    @GetMapping("/admin/users")
    Api<?> students() { return ok(accounts.students()); }

    @PatchMapping("/admin/users/{id}/status")
    Api<?> status(@PathVariable String id, @RequestBody Status data) { return ok(accounts.status(id, data)); }

    @PostMapping("/admin/users/{id}/reset-profile")
    Api<?> resetProfile(@PathVariable String id) { return ok(accounts.resetProfile(id)); }

    @PostMapping("/admin/users/{id}/reset-code")
    Api<?> issue(@PathVariable String id) { return ok(accounts.issue(id)); }
}
